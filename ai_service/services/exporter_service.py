from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter, A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import docx
from docx.shared import Pt, Inches
import io
import cv2
import numpy as np
from PIL import Image

def export_to_searchable_pdf(image: np.ndarray, ocr_segments: list) -> bytes:
    """
    Create a searchable PDF by drawing the image and overlaying invisible text.
    """
    # Convert BGR to RGB
    img_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(img_rgb)
    
    img_width, img_height = pil_img.size
    
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=(img_width, img_height))
    
    # Draw image
    c.drawImage(ImageReader(pil_img), 0, 0, width=img_width, height=img_height)
    
    # Overlay text
    # Note: PDF coordinates start from bottom-left
    for seg in ocr_segments:
        text = seg['text']
        box = seg['box'] # [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
        
        x1, y1 = box[0]
        x2, y2 = box[2]
        
        # Calculate width and height of the box
        w = x2 - x1
        h = y2 - y1
        
        # PDF Y-coordinate (flip from top-left origin)
        pdf_y = img_height - y2
        
        # Draw invisible text
        c.setFillColorRGB(0, 0, 0, 0) # Transparent
        # Estimate font size (this is rough)
        font_size = h * 0.8
        
        # We can't perfectly align font without standard font metrics, 
        # but this makes it searchable.
        # Ideally we'd register a font that supports Vietnamese if needed, 
        # but standard Helvetica handles basic chars. 
        # For full UTF-8 support including Vietnamese, we'd need a TTF.
        # Assuming we might not have a TTF handy, we'll try a standard font 
        # but this might fail for special chars in visible mode. 
        # Since it's invisible, it might be okay for search engines/copy-paste 
        # if the encoding is handled.
        
        # Better: use a standard font but text might be garbled if not supported.
        # ReportLab 'Helvetica' doesn't support full utf-8.
        # Let's try to register a font if available, or fallback.
        try:
             c.setFont("Helvetica", font_size)
        except:
             pass
             
        c.drawString(x1, pdf_y, text)

    c.save()
    buffer.seek(0)
    return buffer.getvalue()

def export_to_docx(segments: list, extracted_fields: dict) -> bytes:
    """
    Create a DOCX file with extracted fields and layout-preserving text.
    """
    doc = docx.Document()
    
    doc.add_heading('OCR Export Results', 0)
    
    # 1. Extracted Fields Table
    doc.add_heading('Extracted Structured Data', level=1)
    table = doc.add_table(rows=1, cols=2)
    table.style = 'Table Grid'
    hdr_cells = table.rows[0].cells
    hdr_cells[0].text = 'Field'
    hdr_cells[1].text = 'Value'
    
    for key, data in extracted_fields.items():
        row_cells = table.add_row().cells
        row_cells[0].text = key
        row_cells[1].text = str(data.get('value', ''))
        
    # 2. Reconstruct Layout for Body Text
    doc.add_heading('Reconstructed Content', level=1)
    
    # Sort segments by Y (top to bottom), then X (left to right)
    # Box format: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
    # Center Y ~ (y1 + y2) / 2
    
    # Helper to get center Y
    def get_y(seg):
        box = seg['box']
        return (box[0][1] + box[2][1]) / 2

    # Simple line grouping algorithm
    sorted_segs = sorted(segments, key=get_y)
    lines = []
    current_line = []
    last_y = -1
    tolerance = 20 # pixels threshold for new line
    
    for seg in sorted_segs:
        y = get_y(seg)
        if last_y == -1 or abs(y - last_y) < tolerance:
            current_line.append(seg)
        else:
            # New line detected
            lines.append(sorted(current_line, key=lambda s: s['box'][0][0]))
            current_line = [seg]
        last_y = y
    
    # Append last line
    if current_line:
        lines.append(sorted(current_line, key=lambda s: s['box'][0][0]))

    # Write to Doc
    p = doc.add_paragraph()
    for line in lines:
        text_line = " ".join([seg['text'] for seg in line])
        p.add_run(text_line + "\n")
    
    buffer = io.BytesIO()
    doc.save(buffer)
    buffer.seek(0)
    return buffer.getvalue()
