# Panduan demo produksi

Buka [www.arus-kas.online](https://www.arus-kas.online), pilih **Masuk**, lalu gunakan akun pemilik `arus.demo.c03ae169@example.org` dan kata sandi yang sudah dibagikan kepada pemilik proyek. Akun ini memiliki akses ke **Kedai Contoh Arus (Data Demo)**. Nama kedai hanya contoh; fitur akuntansi dirancang untuk beragam jenis UMKM.

Data pembuka akuntansi bertanggal 30 Oktober 2026. Catatan kas lama tetap tersedia dalam arsip baca saja. Saldo pembuka akuntansi Rp6.802.000 kas/bank, Rp60.000 piutang, Rp400.000 utang, dan Rp6.462.000 modal. Setelah transaksi contoh hingga November, saldo yang diverifikasi pada 26 November 2026 adalah kas/bank Rp6.792.000, piutang Rp196.000, utang Rp580.000, persediaan Rp130.200, dan aset tetap bruto Rp360.000. Angka akan berubah bila akun demo dipakai untuk mencatat transaksi baru.

## Alur uji

1. **Ringkasan → Beranda dan Proyeksi kas:** periksa saldo yang kini diambil dari jurnal, lalu lihat proyeksi berdasarkan transaksi operasional dan tagihan terbuka.
2. **Kegiatan usaha → Kasir:** cari `Beras Premium Demo` dan `Jasa Pesanan Demo` dari katalog database, masukkan masing-masing ke keranjang, periksa jumlah dan harga tiap baris, lalu pilih lunas atau tempo. Barang stok mengurangi persediaan dan membukukan HPP. Satu keranjang menghasilkan satu struk 58/80 mm atau PDF; tempo menghasilkan satu bon/invoice dan piutang. Pengelola dapat melayani penjualan lunas; bon tempo khusus pemilik. Pemilik dapat membatalkan seluruh dokumen dari riwayat kasir pada bulan terbuka, selama belum ada mutasi stok berikutnya dan bon belum dibayar. Koreksi satu baris dari keranjang tidak tersedia.
3. **Kegiatan usaha → Kas & bank:** lihat mutasi semua akun kas/bank. Pilih **Catat transaksi** untuk mencoba biaya, setoran modal, prive, atau transfer pada bulan yang masih terbuka. Penjualan pelanggan masuk melalui Kasir. Catatan sebelum pembukuan tersedia melalui tautan **Arsip lama** pada halaman ini.
4. **Kegiatan usaha → Tagihan tempo:** periksa pelanggan/pemasok, bon/tagihan, pembayaran sebagian, dan ringkasan umur piutang/utang dalam satu alur. Buka bon penjualan operasional untuk mencetak format 58/80 mm, mengunduh PDF, atau memilih WhatsApp dari menu berbagi perangkat. Membuka percakapan WhatsApp tidak otomatis mengirim lampiran.
5. **Kegiatan usaha → Produk & stok:** periksa produk `Beras Premium Demo`, layanan `Jasa Pesanan Demo`, kartu stok, pembelian beberapa barang dalam satu dokumen, HPP rata-rata bergerak, dan stok opname. Penjualan dilakukan melalui Kasir. Koreksi lama berlaku untuk mutasi satu barang yang memenuhi syarat; dokumen beberapa barang perlu diperiksa sebelum dibukukan.
6. **Kegiatan usaha → Aset tetap:** periksa dua aset contoh, nilai perolehan, umur manfaat, dan perhitungan penyusutan. November 2026 belum disusutkan agar tombol proses bulan tersebut dapat diuji.
7. **Laporan → Laporan keuangan:** baca laba rugi, posisi keuangan, gambar persamaan neraca, dan CaLK ringkas. Pilih 26 November 2026, lalu unduh PDF atau Excel. Laporan ini masih draf.
8. **Laporan → Arus kas aktual:** pilih rentang tanggal setelah pembukuan dimulai. Uang masuk/keluar berasal dari jurnal dan saldo akhir dicocokkan dengan neraca saldo; transfer internal dipisahkan. Unduh PDF atau Excel dari angka yang sama.
9. **Laporan → Analisis penjualan:** bandingkan barang stok yang terjual dan penjualan tempo per pelanggan. Penjualan tunai tanpa produk atau kontak tidak diatribusikan ke tabel tersebut.
10. **Laporan → Jurnal & buku besar:** pilih 26 November 2026, cocokkan total debit/kredit neraca saldo, lalu telusuri mutasi akun.
11. **Data & pengaturan → Daftar akun dan Saldo pembuka:** periksa 15 akun awal serta rincian saldo awal pelanggan/pemasok. Jurnal pembuka hanya dapat dibuat sekali, sehingga pada akun ini form sudah terkunci.
12. **Data & pengaturan → Tutup buku & koreksi:** Oktober 2026 sengaja dibiarkan terbuka untuk pengujian koreksi. Penutupan akan mengunci transaksi bulan itu; lakukan setelah percobaan koreksi Oktober selesai. November belum dapat ditutup sebelum bulan berakhir.
13. **Data & pengaturan → Pengaturan usaha dan Hak akses:** periksa batas aman proyeksi dan undangan pengelola. Saldo pembuka akuntansi tidak diedit dari pengaturan. Pengelola dapat mencatat penjualan tunai, tetapi laporan keuangan dan pengaturan tetap khusus pemilik.

Akun demo adalah data bersama. Transaksi, koreksi, dan penutupan yang dibuat melalui aplikasi tersimpan di produksi. Jangan memasukkan data usaha pribadi atau informasi rahasia.
