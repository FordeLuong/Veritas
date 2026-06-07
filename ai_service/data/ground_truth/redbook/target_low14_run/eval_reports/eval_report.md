# Redbook Hybrid Extraction Evaluation Report

## Summary

- Source files: 14
- Evaluated samples: 14
- Extract errors: 0
- Missing predictions: 23
- Precision: 70.29%
- Recall: 58.33%
- F1: 63.76%

F1 formula: `TP=correct`, `FP=incorrect+unexpected`, `FN=incorrect+missing`; fields where both GT and prediction are null are ignored.

## Figures


Figure notes:
- overall_metrics.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- sample_f1_sorted.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- field_accuracy_top.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- error_breakdown.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- latency_by_sample.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'

## Status Breakdown

| Status | Count |
| --- | --- |
| evaluated | 14 |
| missing_prediction | 23 |

## Lowest F1 Samples

| Sample | Source | Precision | Recall | F1 | Failed |
| --- | --- | --- | --- | --- | --- |
| CN_788_789_790_TN | CN-788-789-790_TN.pdf | 0.5882 | 0.4348 | 0.5000 | 14 |
| CN_840_CD | CN-840_CD.pdf | 0.8000 | 0.4000 | 0.5333 | 12 |
| CN_779_CD | CN-779_CD.pdf | 0.8000 | 0.4444 | 0.5714 | 11 |
| CN_829_830_TN | CN-829-830_TN.pdf | 0.7500 | 0.5000 | 0.6000 | 13 |
| CN_745_746_TN | CN-745_746_TN.pdf | 0.6087 | 0.6087 | 0.6087 | 10 |
| CN_817_CD | CN-817_CD.pdf | 0.6190 | 0.6190 | 0.6190 | 9 |
| CN_717_TN | CN-717_TN.pdf | 0.6429 | 0.6000 | 0.6207 | 8 |
| CN_849_CD | CN-849_CD.pdf | 0.6522 | 0.6250 | 0.6383 | 10 |
| CN_780_781_TN_CN | CN-780-781_TN_CN.pdf | 0.7778 | 0.6087 | 0.6829 | 9 |
| CN_799_CD | CN-799_CD.pdf | 0.6842 | 0.6842 | 0.6842 | 7 |

## Lowest Accuracy Fields

| Path | Accuracy | Correct | Incorrect | Missing | Unexpected |
| --- | --- | --- | --- | --- | --- |
| chu_so_huu[1].cmnd_so | 0.2000 | 2 | 4 | 4 | 0 |
| thong_tin_gcn.so_vao_so_cap | 0.2000 | 2 | 1 | 7 | 1 |
| thua_dat.chi_tiet_su_dung[1].thoi_han | 0.2500 | 2 | 1 | 5 | 0 |
| chu_so_huu[1].ho_ten | 0.2727 | 3 | 5 | 3 | 0 |
| thua_dat.chi_tiet_su_dung[1].dien_tich | 0.3750 | 3 | 0 | 5 | 0 |
| thua_dat.chi_tiet_su_dung[1].muc_dich | 0.3750 | 3 | 0 | 5 | 0 |
| chu_so_huu[0].cmnd_so | 0.3846 | 5 | 7 | 1 | 0 |
| chu_so_huu[1].nam_sinh | 0.4000 | 4 | 3 | 3 | 0 |
| chu_so_huu[0].ho_ten | 0.4286 | 6 | 8 | 0 | 0 |
| thua_dat.chi_tiet_su_dung[0].dien_tich | 0.4286 | 6 | 5 | 3 | 0 |
| chu_so_huu[0].nam_sinh | 0.5714 | 8 | 4 | 2 | 0 |
| thong_tin_gcn.ngay_ky_cap | 0.5714 | 8 | 3 | 3 | 0 |
| thua_dat.chi_tiet_su_dung[0].thoi_han | 0.5714 | 8 | 2 | 4 | 0 |
| thua_dat.chi_tiet_su_dung[0].muc_dich | 0.6429 | 9 | 3 | 2 | 0 |
| chu_so_huu[0].dia_chi_thuong_tru | 0.7143 | 10 | 1 | 3 | 0 |

## Top Error Fields

| Path | Errors |
| --- | --- |
| thong_tin_gcn.so_phat_hanh | 10 |
| thong_tin_gcn.so_vao_so_cap | 9 |
| chu_so_huu[1].ho_ten | 8 |
| chu_so_huu[1].cmnd_so | 8 |
| thua_dat.chi_tiet_su_dung[0].dien_tich | 8 |
| chu_so_huu[0].ho_ten | 8 |
| chu_so_huu[0].cmnd_so | 8 |
| thong_tin_gcn.ngay_ky_cap | 6 |
| chu_so_huu[1].nam_sinh | 6 |
| thua_dat.chi_tiet_su_dung[1].thoi_han | 6 |
| thua_dat.chi_tiet_su_dung[0].thoi_han | 6 |
| chu_so_huu[0].nam_sinh | 6 |
| thua_dat.chi_tiet_su_dung[0].muc_dich | 5 |
| thua_dat.chi_tiet_su_dung[1].muc_dich | 5 |
| thua_dat.chi_tiet_su_dung[1].dien_tich | 5 |
