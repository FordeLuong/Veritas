# Redbook Hybrid Extraction Evaluation Report

## Summary

- Source files: 37
- Evaluated samples: 37
- Extract errors: 0
- Missing predictions: 0
- Precision: 83.00%
- Recall: 72.90%
- F1: 77.62%
- CER: 47.46%
- CAR: 52.54%
- WER: 58.51%

F1 formula: `TP=correct`, `FP=incorrect+unexpected`, `FN=incorrect+missing`; fields where both GT and prediction are null are ignored.
CER/CAR/WER are computed over target fields with non-empty ground truth after text normalization for whitespace/mojibake only.

## Figures

- ![overall_metrics.png](figures/overall_metrics.png)
- ![sample_f1_sorted.png](figures/sample_f1_sorted.png)
- ![field_accuracy_top.png](figures/field_accuracy_top.png)
- ![error_breakdown.png](figures/error_breakdown.png)

Figure notes:
- overall_metrics.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- sample_f1_sorted.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- field_accuracy_top.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- error_breakdown.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'
- latency_by_sample.png skipped: [WinError 5] Access is denied: 'C:\\tmp\\veritas_matplotlib_cache'

## Status Breakdown

| Status | Count |
| --- | --- |
| evaluated | 37 |

## Lowest F1 Samples

| Sample | Source | Precision | Recall | F1 | Failed |
| --- | --- | --- | --- | --- | --- |
| CN_840_CD | CN-840_CD.pdf | 0.8000 | 0.4000 | 0.5333 | 12 |
| CN_788_789_790_TN | CN-788-789-790_TN.pdf | 0.6471 | 0.4583 | 0.5366 | 13 |
| CN_779_CD | CN-779_CD.pdf | 0.8182 | 0.4500 | 0.5806 | 11 |
| CN_817_CD | CN-817_CD.pdf | 0.6190 | 0.5909 | 0.6047 | 9 |
| CN_829_830_TN | CN-829-830_TN.pdf | 0.8125 | 0.5200 | 0.6341 | 12 |
| CN_745_746_TN | CN-745_746_TN.pdf | 0.6522 | 0.6250 | 0.6383 | 9 |
| CN_717_TN | CN-717_TN.pdf | 0.7143 | 0.5882 | 0.6452 | 8 |
| CN_799_CD | CN-799_CD.pdf | 0.7333 | 0.5789 | 0.6471 | 9 |
| CN_780_781_TN_CN | CN-780-781_TN_CN.pdf | 0.7778 | 0.5833 | 0.6667 | 10 |
| CN_849_CD | CN-849_CD.pdf | 0.6957 | 0.6400 | 0.6667 | 9 |

## Lowest Accuracy Fields

| Path | Accuracy | Correct | Incorrect | Missing | Unexpected |
| --- | --- | --- | --- | --- | --- |
| thong_tin_gcn.so_vao_so_cap | 0.2162 | 8 | 8 | 21 | 0 |
| thua_dat.chi_tiet_su_dung[1].thoi_han | 0.3636 | 8 | 6 | 8 | 0 |
| thua_dat.chi_tiet_su_dung[0].thoi_han | 0.5405 | 20 | 6 | 11 | 0 |
| chu_so_huu[1].cmnd_so | 0.5417 | 13 | 4 | 7 | 0 |
| thua_dat.chi_tiet_su_dung[1].dien_tich | 0.5455 | 12 | 3 | 7 | 0 |
| thua_dat.chi_tiet_su_dung[1].muc_dich | 0.5909 | 13 | 3 | 6 | 0 |
| chu_so_huu[1].ho_ten | 0.6000 | 15 | 5 | 5 | 0 |
| thong_tin_gcn.ngay_ky_cap | 0.6216 | 23 | 7 | 7 | 0 |
| thua_dat.chi_tiet_su_dung[0].dien_tich | 0.6216 | 23 | 9 | 5 | 0 |
| chu_so_huu[1].nam_sinh | 0.6667 | 16 | 3 | 5 | 0 |
| chu_so_huu[0].ho_ten | 0.7297 | 27 | 10 | 0 | 0 |
| thua_dat.chi_tiet_su_dung[0].muc_dich | 0.7297 | 27 | 7 | 3 | 0 |
| chu_so_huu[0].cmnd_so | 0.7500 | 27 | 8 | 1 | 0 |
| chu_so_huu[1].dia_chi_thuong_tru | 0.7600 | 19 | 1 | 5 | 0 |
| thua_dat.nguon_goc | 0.8108 | 30 | 4 | 3 | 0 |

## Top Error Fields

| Path | Errors |
| --- | --- |
| thong_tin_gcn.so_vao_so_cap | 29 |
| thua_dat.chi_tiet_su_dung[0].thoi_han | 17 |
| thong_tin_gcn.ngay_ky_cap | 14 |
| thua_dat.chi_tiet_su_dung[0].dien_tich | 14 |
| thua_dat.chi_tiet_su_dung[1].thoi_han | 14 |
| bang_toa_do_goc_ranh.he_toa_do | 12 |
| chu_so_huu[1].cmnd_so | 11 |
| thua_dat.chi_tiet_su_dung[1].dien_tich | 10 |
| chu_so_huu[1].ho_ten | 10 |
| thua_dat.chi_tiet_su_dung[0].muc_dich | 10 |
| chu_so_huu[0].ho_ten | 10 |
| thua_dat.chi_tiet_su_dung[1].muc_dich | 9 |
| chu_so_huu[0].cmnd_so | 9 |
| chu_so_huu[1].nam_sinh | 8 |
| thua_dat.nguon_goc | 7 |
