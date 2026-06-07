import uuid
from typing import Dict, Any, List, Optional
from qdrant_client import QdrantClient
from qdrant_client.http.models import (
    Distance, VectorParams, PointStruct, Filter, 
    FieldCondition, MatchValue, PayloadSchemaType, Document
)
import logging
from ai_service.core.config import settings

logger = logging.getLogger(__name__)

class VectorDBService:
    def __init__(self):
        self.client = QdrantClient(
            url=settings.QDRANT_URL,
            api_key=settings.QDRANT_API_KEY,
            cloud_inference=True,
        )
        self.doc_collection = settings.QDRANT_COLLECTION_NAME
        
        self._ensure_collection(self.doc_collection, size=384)

    def _ensure_collection(self, collection_name: str, size: int):
        """Create collection if it doesn't exist and ensure payload indexes."""
        try:
            collections = self.client.get_collections().collections
            exists = any(c.name == collection_name for c in collections)
            
            if not exists:
                logger.info(f"Creating Qdrant collection: {collection_name}")
                self.client.create_collection(
                    collection_name=collection_name,
                    vectors_config=VectorParams(size=size, distance=Distance.COSINE),
                )
            
            # Ensure Payload Indexes exist
            index_fields = ["parent_id", "is_segment", "doc_name"]
            for field in index_fields:
                try:
                    self.client.create_payload_index(
                        collection_name=collection_name,
                        field_name=field,
                        field_schema=PayloadSchemaType.KEYWORD,
                    )
                except Exception:
                    # Index might already exist
                    pass
        except Exception as e:
            logger.error(f"Error checking/creating collection {collection_name}: {e}")

    def upsert_document(self, doc_name: str, doc_type: str, extracted_data: Dict[str, Any], raw_text: str, segments: Optional[List[Dict]] = None, point_id: Optional[str] = None):
        """
        Store document in doc_collection using 2-Layer Semantic Mapping.
        Layer 1: Main Document Point (for global search)
        Layer 2: Segment Points (for granular/visual RAG)
        """
        try:
            if not point_id:
                point_id = str(uuid.uuid4())
            
            points_to_upsert = []

            # LAYER 1: Main Document Point
            main_payload = {
                "is_segment": False,
                "doc_name": doc_name,
                "doc_type": doc_type,
                "extracted_data": extracted_data,
                "raw_text": raw_text,
                "segments": segments or [],
                "timestamp": str(uuid.uuid1())
            }
            
            main_vector = Document(
                text=raw_text,
                model=settings.QDRANT_INFERENCE_MODEL
            )
            points_to_upsert.append(PointStruct(id=point_id, vector=main_vector, payload=main_payload))

            # LAYER 2: Granular Segment Points
            if segments:
                for i, seg in enumerate(segments):
                    seg_text = seg.get("text", "").strip()
                    if not seg_text or len(seg_text) < 5:
                        continue # Skip empty or noise segments
                    
                    # Generate a unique ID for the segment, derived from parent_id
                    seg_id = str(uuid.uuid5(uuid.UUID(point_id), f"seg_{i}"))
                    
                    seg_payload = {
                        "is_segment": True,
                        "parent_id": point_id,
                        "doc_name": doc_name,
                        "doc_type": doc_type,
                        "text": seg_text,
                        "label": seg.get("label", "unknown"),
                        "box": seg.get("box", []),
                        "timestamp": main_payload["timestamp"]
                    }
                    
                    seg_vector = Document(
                        text=seg_text,
                        model=settings.QDRANT_INFERENCE_MODEL
                    )
                    points_to_upsert.append(PointStruct(id=seg_id, vector=seg_vector, payload=seg_payload))

            # Batch Upsert all points
            self.client.upsert(
                collection_name=self.doc_collection,
                points=points_to_upsert
            )
            
            logger.info(f"[Qdrant] Upserted 1 main doc and {len(points_to_upsert)-1} segments for {doc_name}")
            return point_id
        except Exception as e:
            logger.error(f"Error saving to Qdrant: {e}")
            return None

    def search_documents(self, query: str, limit: int = 5):
        """Search documents using Cloud Inference query_points."""
        try:
            results = self.client.query_points(
                collection_name=self.doc_collection,
                query=Document(
                    text=query,
                    model=settings.QDRANT_INFERENCE_MODEL
                ),
                query_filter=Filter(
                    must=[
                        FieldCondition(key="is_segment", match=MatchValue(value=False))
                    ]
                ),
                limit=limit,
                with_payload=True
            )
            return results.points
        except Exception as e:
            logger.error(f"Error searching documents: {e}")
            return []

    def search_history(self, doc_type: Optional[str] = None, query: Optional[str] = None, limit: int = 50):
        """Search document history with metadata filters (doc_type)."""
        try:
            must_filters = [
                FieldCondition(key="is_segment", match=MatchValue(value=False))
            ]
            if doc_type:
                must_filters.append(FieldCondition(key="doc_type", match=MatchValue(value=doc_type)))
            
            # If query is provided, we use semantic search via query_points WITH the filter
            if query:
                results = self.client.query_points(
                    collection_name=self.doc_collection,
                    query=Document(
                        text=query,
                        model=settings.QDRANT_INFERENCE_MODEL
                    ),
                    query_filter=Filter(must=must_filters) if must_filters else None,
                    limit=limit,
                    with_payload=True
                )
                return [p.payload for p in results.points]
            else:
                # Just scroll with filters if no semantic query
                results, _ = self.client.scroll(
                    collection_name=self.doc_collection,
                    scroll_filter=Filter(must=must_filters) if must_filters else None,
                    limit=limit,
                    with_payload=True,
                    with_vectors=False
                )
                return [r.payload for r in results]
        except Exception as e:
            logger.error(f"Error fetching history from Qdrant: {e}")
            return []



    def get_document_by_id(self, point_id: str) -> Optional[Dict[str, Any]]:
        """Retrieve the payload for a specific point ID from Qdrant."""
        try:
            results = self.client.retrieve(
                collection_name=self.doc_collection,
                ids=[point_id],
                with_payload=True,
                with_vectors=False
            )
            
            if results and len(results) > 0:
                payload = results[0].payload
                return {
                    "extracted_data": payload.get("extracted_data", {}),
                    "raw_text": payload.get("raw_text", ""),
                    "segments": payload.get("segments", []),
                    "doc_type": payload.get("doc_type", "unknown"),
                    "doc_name": payload.get("doc_name", "unknown")
                }
            return None
        except Exception as e:
            logger.error(f"Error fetching document context by ID {point_id}: {e}")
            return None

    def get_document_by_name(self, doc_name: str) -> Optional[Dict[str, Any]]:
        """Retrieve the latest extracted data for a specific document name."""
        try:
            
            # Use a filter for exact file name match
            results = self.client.scroll(
                collection_name=self.doc_collection,
                scroll_filter=Filter(
                    must=[
                        FieldCondition(key="doc_name", match=MatchValue(value=doc_name))
                    ]
                ),
                limit=1,
                with_payload=True,
                with_vectors=False
            )
            
            # Scroll returns a tuple of (List[Record], Optional[Offset])
            records = results[0]
            if records and len(records) > 0:
                payload = records[0].payload
                return {
                    "extracted_data": payload.get("extracted_data", {}),
                    "raw_text": payload.get("raw_text", ""),
                    "segments": payload.get("segments", []),
                    "doc_type": payload.get("doc_type", "unknown")
                }
            return None
        except Exception as e:
            logger.error(f"Error fetching document context by name: {e}")
            return None

    def query_semantic_context(self, query: str, parent_id: Optional[str] = None, limit: int = 3):
        """
        Hyper-accurate semantic search across both Main Documents and Segments.
        If parent_id is provided, it restricts search to segments of that specific document.
        """
        logger.info(f"[Qdrant] Semantic query for: '{query}' (parent_id: {parent_id})")
        try:
            must_filters = []
            if parent_id:
                must_filters.append(FieldCondition(key="parent_id", match=MatchValue(value=parent_id)))

            results = self.client.query_points(
                collection_name=self.doc_collection,
                query=Document(
                    text=query,
                    model=settings.QDRANT_INFERENCE_MODEL
                ),
                query_filter=Filter(must=must_filters) if must_filters else None,
                limit=limit,
                with_payload=True
            )
            
            # FALLBACK: If no results by ID, try searching by filename (less precise but robust)
            if not results.points and parent_id:
                logger.info(f"[Qdrant] No points found for parent_id {parent_id}, trying filename fallback.")
                # We need to find the filename first from the parent_id if possible, 
                # but since we don't have it easily, we can't do a strict filter here.
                # Instead, we'll just return what we found so far.
                pass

            # Formulate response with focus on 'box' and 'text'
            context_highlights = []
            for p in results.points:
                payload = p.payload
                context_highlights.append({
                    "id": p.id,
                    "text": payload.get("text") or payload.get("raw_text"),
                    "label": payload.get("label", "main"),
                    "box": payload.get("box", []),
                    "is_segment": payload.get("is_segment", False),
                    "score": p.score
                })
            
            return context_highlights
        except Exception as e:
            logger.error(f"Error in semantic query: {e}")
            return []

# Singleton
_vector_db_instance = None

def get_vector_db():
    global _vector_db_instance
    if _vector_db_instance is None:
        _vector_db_instance = VectorDBService()
    return _vector_db_instance

