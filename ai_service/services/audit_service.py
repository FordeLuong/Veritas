from datetime import datetime
from typing import List, Dict, Any

class AuditLog:
    def __init__(self, action: str, doc_name: str, details: Dict[str, Any], status: str = "SUCCESS"):
        self.timestamp = datetime.now()
        self.action = action
        self.doc_name = doc_name
        self.details = details
        self.status = status

    def to_dict(self):
        return {
            "timestamp": self.timestamp.strftime("%Y-%m-%d %H:%M:%S"),
            "action": self.action,
            "doc_name": self.doc_name,
            "status": self.status,
            "details": self.details
        }

class AuditService:
    def __init__(self):
        self.logs: List[AuditLog] = []

    def log(self, action: str, doc_name: str, details: Dict[str, Any], status: str = "SUCCESS"):
        entry = AuditLog(action, doc_name, details, status)
        self.logs.append(entry)
        return entry

    def get_logs(self) -> List[Dict[str, Any]]:
        return [log.to_dict() for log in reversed(self.logs)]

    def get_metrics(self) -> Dict[str, Any]:
        total = len(self.logs)
        if total == 0:
            return {
                "total_processed": 0,
                "success_rate": 0,
                "avg_confidence": 0,
                "avg_inference_time": 0
            }
        
        success_count = len([l for l in self.logs if l.status == "SUCCESS"])
        
        # Calculate avg confidence from extraction logs
        confidences = []
        inference_times = []
        
        for log in self.logs:
            if "confidence" in log.details:
                confidences.append(log.details["confidence"])
            if "inference_time" in log.details:
                inference_times.append(log.details["inference_time"])

        avg_conf = sum(confidences) / len(confidences) if confidences else 0
        avg_time = sum(inference_times) / len(inference_times) if inference_times else 0

        return {
            "total_processed": total,
            "success_rate": round((success_count / total) * 100, 1),
            "avg_confidence": round(avg_conf, 2),
            "avg_inference_time": round(avg_time, 2)
        }
