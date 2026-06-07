# Redbook Hybrid Extraction Evaluation Report

## Summary

- Source files: 37
- Evaluated samples: 30
- Extract errors: 0
- Missing predictions: 0
- Precision: 85.20%
- Recall: 77.80%
- F1: 81.33%
- CER: 47.25%
- CAR: 52.75%
- WER: 58.96%

F1 formula: `TP=correct`, `FP=incorrect+unexpected`, `FN=incorrect+missing`; fields where both GT and prediction are null are ignored.
CER/CAR/WER are computed over target fields with non-empty ground truth after text normalization for whitespace/mojibake only.

## Figures

- ![overall_metrics.png](figures/overall_metrics.png)
- ![sample_f1_sorted.png](figures/sample_f1_sorted.png)
- ![field_accuracy_top.png](figures/field_accuracy_top.png)
- ![error_breakdown.png](figures/error_breakdown.png)
- ![latency_by_sample.png](figures/latency_by_sample.png)

## Status Breakdown

| Status | Count |
| --- | --- |
| evaluated | 30 |

## Lowest F1 Samples

| Sample | Source | Precision | Recall | F1 | Failed |
| --- | --- | --- | --- | --- | --- |
| CN_745_746_TN | CN-745_746_TN.pdf | 0.6522 | 0.6250 | 0.6383 | 9 |
| CN_799_CD | CN-799_CD.pdf | 0.7333 | 0.5789 | 0.6471 | 9 |
| CN_780_781_TN_CN | CN-780-781_TN_CN.pdf | 0.7778 | 0.5833 | 0.6667 | 10 |
| CN_825_CD | CN-825_CD.pdf | 0.7333 | 0.6471 | 0.6875 | 6 |
| CN_715_CD | CN-715_CD.pdf | 0.8421 | 0.6400 | 0.7273 | 9 |
| CN_803_CD | CN-803_CD.pdf | 0.8571 | 0.6316 | 0.7273 | 7 |
| CN_723_TA | CN-723_TA.pdf | 0.7500 | 0.7143 | 0.7317 | 7 |
| CN_714_CD | CN-714_CD.pdf | 0.7727 | 0.7083 | 0.7391 | 8 |
| CN_783_CD | CN-783_CD.pdf | 0.7647 | 0.7222 | 0.7429 | 5 |
| CN_697_CD | CN-697_CD.pdf | 0.8947 | 0.6800 | 0.7727 | 8 |

## Lowest Accuracy Fields

| Path | Accuracy | Correct | Incorrect | Missing | Unexpected |
| --- | --- | --- | --- | --- | --- |
| thong_tin_gcn.so_vao_so_cap | 0.2667 | 8 | 6 | 16 | 0 |
| thua_dat.chi_tiet_su_dung[1].thoi_han | 0.4118 | 7 | 6 | 4 | 0 |
| thua_dat.chi_tiet_su_dung[0].thoi_han | 0.5333 | 16 | 5 | 9 | 0 |
| thua_dat.chi_tiet_su_dung[1].dien_tich | 0.6471 | 11 | 3 | 3 | 0 |
| chu_so_huu[1].cmnd_so | 0.6500 | 13 | 2 | 5 | 0 |
| thong_tin_gcn.ngay_ky_cap | 0.6667 | 20 | 5 | 5 | 0 |
| thua_dat.chi_tiet_su_dung[0].dien_tich | 0.6667 | 20 | 7 | 3 | 0 |
| chu_so_huu[1].ho_ten | 0.7000 | 14 | 3 | 3 | 0 |
| thua_dat.chi_tiet_su_dung[0].muc_dich | 0.7000 | 21 | 7 | 2 | 0 |
| thua_dat.chi_tiet_su_dung[1].muc_dich | 0.7059 | 12 | 3 | 2 | 0 |
| chu_so_huu[1].dia_chi_thuong_tru | 0.8000 | 16 | 1 | 3 | 0 |
| chu_so_huu[1].nam_sinh | 0.8000 | 16 | 1 | 3 | 0 |
| chu_so_huu[0].ho_ten | 0.8333 | 25 | 5 | 0 | 0 |
| thong_tin_gcn.co_quan_cap | 0.8333 | 25 | 5 | 0 | 0 |
| thua_dat.thua_dat_so | 0.8519 | 23 | 3 | 1 | 0 |

## Top Error Fields

| Path | Errors |
| --- | --- |
| thong_tin_gcn.so_vao_so_cap | 22 |
| thua_dat.chi_tiet_su_dung[0].thoi_han | 14 |
| bang_toa_do_goc_ranh.he_toa_do | 11 |
| thong_tin_gcn.ngay_ky_cap | 10 |
| thua_dat.chi_tiet_su_dung[0].dien_tich | 10 |
| thua_dat.chi_tiet_su_dung[1].thoi_han | 10 |
| thua_dat.chi_tiet_su_dung[0].muc_dich | 9 |
| chu_so_huu[1].cmnd_so | 7 |
| thua_dat.chi_tiet_su_dung[1].dien_tich | 6 |
| chu_so_huu[1].ho_ten | 6 |
| thua_dat.chi_tiet_su_dung[1].muc_dich | 5 |
| thong_tin_gcn.co_quan_cap | 5 |
| chu_so_huu[0].ho_ten | 5 |
| thua_dat.thua_dat_so | 4 |
| chu_so_huu[1].nam_sinh | 4 |
