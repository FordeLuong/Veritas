'use client';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

interface Log {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  action: string;
  user: string;
  timestamp: string;
  details: string;
}

const mockLogs: Log[] = [
  { id: '1', type: 'success', action: 'Tài liệu đã xử lý',   user: 'nguyen.van.a@stnmt.gov.vn', timestamp: '2024-03-15 14:32', details: 'Trích xuất PDF GCN thành công (OCR Paddle)' },
  { id: '2', type: 'error',   action: 'Xử lý thất bại',      user: 'tran.thi.b@stnmt.gov.vn',   timestamp: '2024-03-15 14:28', details: 'EasyOCR lỗi trên file ảnh bị hỏng' },
  { id: '3', type: 'success', action: 'Đăng nhập thành công', user: 'le.van.c@stnmt.gov.vn',     timestamp: '2024-03-15 14:25', details: 'Đăng nhập từ 192.168.1.100' },
  { id: '4', type: 'info',    action: 'Cập nhật hệ thống',    user: 'system',                     timestamp: '2024-03-15 14:00', details: 'Tesseract engine cập nhật lên v5.2.1' },
  { id: '5', type: 'success', action: 'So sánh hoàn tất',     user: 'pham.thi.d@stnmt.gov.vn',   timestamp: '2024-03-15 13:45', details: 'Hai hợp đồng so sánh — độ tương đồng 87%' },
  { id: '6', type: 'warning', action: 'Token sử dụng cao',    user: 'system',                     timestamp: '2024-03-15 13:30', details: 'Mức sử dụng token hàng ngày vượt 80%' },
];

const typeConfig = {
  success: { Icon: CheckCircle2, dotClass: 'bg-emerald-500', labelClass: 'status-success' },
  error:   { Icon: AlertCircle,  dotClass: 'bg-red-500',     labelClass: 'status-error'   },
  warning: { Icon: AlertCircle,  dotClass: 'bg-amber-500',   labelClass: 'status-warning' },
  info:    { Icon: Info,         dotClass: 'bg-blue-500',    labelClass: 'status-info'    },
};

export default function SystemLogs() {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-foreground">Nhật ký hệ thống</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Hoạt động gần đây</p>
      </div>

      <div className="space-y-2">
        {mockLogs.map((log) => {
          const { Icon, dotClass, labelClass } = typeConfig[log.type];
          return (
            <div
              key={log.id}
              className="bg-card border border-border rounded-md p-4 flex gap-4 surface-interactive"
            >
              <div className="flex-shrink-0 mt-0.5">
                <div className={`w-2 h-2 rounded-full mt-1.5 ${dotClass}`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">{log.action}</p>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{log.details}</p>
                  </div>
                  <div className="text-right flex-shrink-0 space-y-0.5">
                    <p className="text-xs text-muted-foreground">{log.timestamp}</p>
                    <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${labelClass}`}>
                      {log.user === 'system' ? 'system' : log.user.split('@')[0]}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="text-center">
        <button className="text-sm text-primary hover:text-primary/80 font-medium transition-pro">
          Tải thêm nhật ký
        </button>
      </div>
    </div>
  );
}
