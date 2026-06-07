import docx
import difflib
import io

def read_docx(file_stream) -> str:
    """Read full text from a DOCX file stream."""
    try:
        doc = docx.Document(file_stream)
        full_text = []
        for para in doc.paragraphs:
            full_text.append(para.text)
        return '\n'.join(full_text)
    except Exception as e:
        return f"Error reading DOCX: {str(e)}"

def generate_side_by_side_diff(text1: str, text2: str) -> str:
    """
    Generate a simple HTML diff of two texts.
    Returns HTML string suitable for Streamlit.
    """
    d = difflib.HtmlDiff()
    # wrap column width to avoid overly wide tables
    html = d.make_file(
        text1.splitlines(), 
        text2.splitlines(), 
        fromdesc="Source A", 
        todesc="Source B",
        context=True, # Show context lines
        numlines=2
    )
    
    # Custom CSS to make it look decent in Streamlit
    style = """
    <style>
    table.diff {font-family:Courier; border:medium;}
    .diff_header {background-color:#e0e0e0}
    td.diff_header {text-align:right}
    .diff_next {background-color:#c0c0c0}
    .diff_add {background-color:#aaffaa}
    .diff_chg {background-color:#ffff77}
    .diff_sub {background-color:#ffaaaa}
    </style>
    """
    return style + html

def get_edits_string(text1: str, text2: str) -> str:
    """Return a unified diff string."""
    diff = difflib.unified_diff(
        text1.splitlines(), 
        text2.splitlines(), 
        lineterm=''
    )
    return '\n'.join(list(diff))
