"""'Beni kontrol et' değerlendirme seti: kaynak sayfaları + öğrenci cümlesi + beklenen sonuç.

Beklenen: VAR (kaynakta var), KISMEN, YOK, CELISIYOR. Cümleler ayarlama yapılmadan ÖNCE yazıldı.
`ANA` seti iyileştirme sırasında bakılan settir; `KONTROL` seti ona bakılarak kural yazılmayan
ayrı settir (aşırı uyumu görmek için).
"""

SOURCES = [
    "Yığın (stack) son giren ilk çıkar (LIFO) ilkesiyle çalışır. Ekleme push, çıkarma pop işlemiyle yapılır.",
    "Kuyruk (queue) ilk giren ilk çıkar (FIFO) ilkesiyle çalışır. Elemanlar sona eklenir ve baştan silinir.",
    "İkili arama yalnızca sıralı dizilerde çalışır. Her adımda arama aralığı yarıya iner. "
    "En kötü durum karmaşıklığı O(log n) olur.",
    "Fotosentez sırasında bitkiler ışık enerjisini kimyasal enerjiye dönüştürür ve oksijen açığa çıkarır. "
    "Bu olay kloroplastta gerçekleşir.",
    "Derleyici kaynak kodun tamamını makine koduna çevirir. Yorumlayıcı ise kodu satır satır çalıştırır.",
    "Önbellek sık kullanılan verileri tutar. Önbellek ana belleğe göre daha hızlıdır ve daha küçüktür.",
    "TCP bağlantı yönelimli ve güvenilir bir protokoldür. Kaybolan paketler yeniden gönderilir.",
    "UDP bağlantısız bir protokoldür. UDP güvenilir değildir ve paket sırasını garanti etmez.",
]

ANA = [
    ("Stack'te en son eklenen eleman ilk olarak çıkarılır.", "VAR"),
    ("Kuyrukta ilk gelen eleman ilk çıkar.", "VAR"),
    ("Binary search sadece sıralanmış dizilerde kullanılabilir.", "VAR"),
    ("İkili aramada her adımda arama alanı ikiye bölünür.", "VAR"),
    ("Bitkiler fotosentez yaparken oksijen üretir.", "VAR"),
    ("Yorumlayıcı programı satır satır yürütür.", "VAR"),
    ("Cache ana bellekten daha süratlidir.", "VAR"),
    ("TCP bağlantı tabanlı ve güvenilir bir protokoldür.", "VAR"),
    ("Derleyici kaynak kodun tamamını makine koduna çevirir ve bütün hataları otomatik düzeltir.", "KISMEN"),
    ("Yığın LIFO ilkesiyle çalışır ve elemanlara anahtarla doğrudan erişilir.", "KISMEN"),
    ("UDP bağlantısız bir protokoldür ve verileri şifreleyerek gönderir.", "KISMEN"),
    ("Hash tablosu çakışmaları zincirleme yöntemiyle çözer.", "YOK"),
    ("DNS alan adlarını IP adreslerine çevirir.", "YOK"),
    ("Mitokondri hücrenin enerji santralidir.", "YOK"),
    ("Blockchain yeni blokları madencilik ile doğrular.", "YOK"),
    ("Kuyrukta son giren eleman ilk çıkar.", "CELISIYOR"),
    ("İkili aramanın en kötü durum karmaşıklığı O(n) olur.", "CELISIYOR"),
    ("UDP güvenilir bir protokoldür.", "CELISIYOR"),
    ("İkili arama sırasız dizilerde de çalışır.", "CELISIYOR"),
    ("Önbellek ana belleğe göre daha yavaştır.", "CELISIYOR"),
]

KONTROL = [
    ("Yığına eleman eklemek için push işlemi kullanılır.", "VAR"),
    ("Kuyrukta yeni elemanlar sona eklenir.", "VAR"),
    ("Kloroplast fotosentezin yapıldığı yerdir.", "VAR"),
    ("Compiler kodun tümünü makine diline dönüştürür.", "VAR"),
    ("Kaybolan paketler TCP tarafından tekrar iletilir.", "VAR"),
    ("Önbellek çok sık erişilen bilgileri saklar.", "VAR"),
    ("Fotosentez kloroplastta gerçekleşir ve glikoz depolanır.", "KISMEN"),
    ("İşlemci kesmeleri öncelik sırasına göre işler.", "YOK"),
    ("Sanal bellek disk alanını RAM gibi kullanır.", "YOK"),
    ("UDP paketlerin sırasını garanti eder.", "CELISIYOR"),
    ("Yığın ilk giren ilk çıkar ilkesiyle çalışır.", "CELISIYOR"),
    ("TCP güvenilir olmayan bir protokoldür.", "CELISIYOR"),
]
