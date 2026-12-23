# LinkOS لراوتر KT TI04-708H

فيرموير OpenWrt 25.12.6 مع واجهة ويب بتبويبات على طراز أجهزة الوايرلس الاحترافية.

> **لم يُبنَ هذا المستودع بعد ولم يُجرَّب على جهاز حقيقي.** ابنِه، ثم شغّله من الذاكرة (RAM) أولاً قبل الكتابة على الفلاش.

## تحقّق من جهازك قبل أي شيء
- المدعوم فقط: **allRadio TI04-708H / WGHE010100** بمعالج **Qualcomm IPQ4018**، ذاكرة 256MB، وفلاش NAND سعة 128MB.
- **لا تستخدمه** على Mercury KM08-708H أو Davolink DV01-901H. كلها تُباع باسم "KT GiGA WiFi Wave2" لكنها أجهزة مختلفة.
- معالجات QCA9557 و MT7621 المذكورة في بعض المصادر ليست لهذا الجهاز.
- إن كان جهازك يعمل بالفعل على OpenWrt، نفّذ `ubus call system board`. إذا لم يكن `board_name` هو `allradio,ti04-708h` (مثلاً `mercury,ti04_708h_v2`) فالتقسيم وطريقة الإقلاع قد يختلفان. **لا تفلّش** صورة sysupgrade فوقه.

دعم الجهاز مأخوذ من المنفذ المجتمعي [fast1ine/openwrt-ti04-708h](https://github.com/fast1ine/openwrt-ti04-708h) (GPL-2.0). وهو غير مدعوم رسمياً من OpenWrt. يجلبه سير البناء وقت البناء.

## البناء على GitHub
1. أنشئ مستودعاً جديداً وارفع **كل** الملفات، بما فيها المجلد المخفي `.github`:
   ```
   git init && git add -A && git commit -m "LinkOS" && git branch -M main
   git remote add origin https://github.com/USER/REPO.git && git push -u origin main
   ```
2. افتح Actions ← Build LinkOS firmware ← Run workflow.
3. اختر `COUNTRY` (رمز البلد الذي ستشغّل فيه الجهاز) و `NET_MODE`.
4. بعد عدة ساعات نزّل الملف `linkos-ti04-708h` من صفحة التشغيل.

ملاحظة: رمز بعض الدول (ومنها `YE`) قد لا يسمح بقناة 5GHz رقم 36 في قاعدة الترددات. إن لم تظهر شبكة 5G فراجع `iw reg get` و `logread`.

الملفات الناتجة: `initramfs-uImage.itb` (تشغيل من RAM)، و`squashfs-sysupgrade.bin`، و`squashfs-factory.ubi`.

## التثبيت من فيرموير KT الأصلي
**هذا يمسح الفيرموير الأصلي، ويحتاج إلى فتح الجهاز.** الأدوات: محوّل USB-TTL بجهد 3.3V، لحام لأربعة دبابيس UART، خادم TFTP، وكابل شبكة. لا توجد طريقة مؤكدة للتفليش من صفحة KT الأصلية.

اتبع صور وخطوات [README المنفذ](https://github.com/fast1ine/openwrt-ti04-708h#installation)، مع هذه الفروق:

1. UART بسرعة 115200. لا توصل دبوس 5V.
2. لدخول U-Boot: صِل CS# (الدبوس 1) بـ VCC (الدبوس 8) في شريحة NAND أثناء التشغيل، ثم فك التوصيل عند ظهور `(IPQ40xx) #`. انزع المشتت الحراري قبل ذلك، وأعده بعد الانتهاء.
3. شغّل من RAM:
   ```
   setenv ipaddr 192.168.1.1
   setenv serverip <PC_IP>
   setenv bootargs console=ttyMSM0,115200n8
   tftpboot 0x84000000 <initramfs-uImage.itb>
   bootm 0x84000000
   ```
4. بعد إقلاع LinkOS يكون العنوان **192.168.1.20** (وليس 192.168.1.1)، والدخول `root` / `ubnt`. اضبط حاسوبك مثلاً على `192.168.1.10`.
5. **خذ نسخة احتياطية كاملة** واحفظها لنفسك:
   ```
   ssh root@192.168.1.20 cat /proc/mtd > mtd.txt
   for i in 0 1 2 3 4 5 6 7 8 9; do ssh root@192.168.1.20 "cat /dev/mtd$i" > mtd$i.bin; done
   ```
6. انسخ الصورة: `cat <sysupgrade.bin> | ssh root@192.168.1.20 'cat > /tmp/sysupgrade.bin'`
7. على الراوتر:
   ```
   fw_setenv bootargs 'console=ttyMSM0,115200n8'
   fw_setenv bootcmd 'nand device 1 && setenv mtdids nand1=nand1 && setenv mtdparts mtdparts=nand1:0x8000000@0x0(ubi) && ubi part ubi && ubi read 0x84000000 kernel && bootm 0x84000000'
   fw_printenv bootargs bootcmd
   sysupgrade -n /tmp/sysupgrade.bin
   ```
   إن فشل sysupgrade فراجع طريقة `factory.ubi` في README المنفذ.

**التحديث لاحقاً:** من الواجهة: System ← Firmware upload.

## الإعدادات الافتراضية
| | |
|---|---|
| العنوان | 192.168.1.20 / 255.255.255.0 |
| الدخول | `ubnt` أو `root`، وكلمة المرور `ubnt` |
| 2.4GHz | `AbduRaheem_2G`، مفتوحة، قناة 6، HT20، AP |
| 5GHz | `AbduRaheem_5G`، مفتوحة، قناة 36، VHT40، AP WDS |
| الوضع | Bridge: كل المنافذ في جسر واحد، وخادم DHCP معطّل |

في وضع Bridge وصّل الراوتر بشبكتك التي توزّع العناوين. للوصول إلى الواجهة يجب أن يكون حاسوبك في نطاق 192.168.1.x.

**أمان:** الشبكتان مفتوحتان وكلمة المرور معروفة، فأي شخص في المدى يستطيع التحكم بالراوتر. غيّر كلمة المرور من System، وفعّل WPA2 من Wireless، فور أول دخول.

## التحقق بعد التثبيت
```
ubus call system board      # board_name = allradio,ti04-708h
uci show wireless
iw reg get
iwinfo
pgrep -af linkos-discoveryd
```
ثم افتح http://192.168.1.20

## الفروق عن الطلب الأصلي
- **الواجهة بتصميم واسم خاصين (LinkOS)** وليست نسخة من airOS أو شعار Ubiquiti. هي تطبيق ويب مستقل يتصل بـ ubus، وتبقى LuCI متاحة من رابط Advanced LuCI.
- **لا يوجد تعديل على قاعدة الترددات** ولا `unlock-txpower.sh`. القدرة تُترك على أقصى ما تسمح به أنظمة البلد المختار.
- **بناء من المصدر** بدل ImageBuilder، لأن الجهاز غير مدعوم رسمياً. لذلك لا يمكن تثبيت وحدات kernel من المستودعات الرسمية لاحقاً.
- `wpad-mbedtls` الكاملة بدل نسخة openssl.
- خدمة الاكتشاف مكتوبة بلغة C. ظهور الجهاز في أدوات Ubiquiti و UISP لم يُختبر، والربط والإدارة من UISP غير مدعومين.
- VLAN من LuCI. قوة الإشارة تُعرض لكل محطة، لا لكل سلسلة هوائي.
