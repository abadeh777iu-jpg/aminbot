<?php
session_start();

function http_post_json(string $url, array $payload, array $headers = []): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 20,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_HTTPHEADER     => array_merge([
            'Content-Type: application/json',
            'Accept: application/json',
        ], $headers),
        CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_UNICODE),
    ]);
    $res  = curl_exec($ch);
    $err  = curl_error($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    return [
        'http_code' => $code,
        'curl_err'  => $err ?: null,
        'json'      => is_string($res) ? json_decode($res, true) : null,
        'raw'       => $res,
    ];
}

$error = null;
$success = null;
$debug = null;

// خروج از حساب
if (isset($_GET['logout'])) {
    session_destroy();
    header('Location: ' . strtok($_SERVER['REQUEST_URI'], '?'));
    exit;
}

// مرحله ۱: ارسال درخواست کد OTP واقعی به پاپوس
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'send_otp') {
    $apiKey     = trim((string) ($_POST['pappus_key'] ?? ''));
    $headerType = $_POST['header_type'] ?? 'bearer';
    $mobile     = trim((string) ($_POST['mobile'] ?? ''));

    $_SESSION['pappus_key']  = $apiKey;
    $_SESSION['header_type'] = $headerType;

    $code = (string) random_int(10000, 99999);
    $authHeader = $headerType === 'x-api-key'
        ? 'X-API-Key: ' . $apiKey
        : 'Authorization: Bearer ' . $apiKey;

    $res = http_post_json('https://my.pappus.ir/api/v1/otp', [
        'mobile' => $mobile,
        'code'   => $code,
    ], [$authHeader]);

    $debug = $res;

    if ($res['http_code'] >= 200 && $res['http_code'] < 300) {
        $_SESSION['pending_otp'] = [
            'mobile'  => $mobile,
            'code'    => $code,
            'expires' => time() + 180,
        ];
        $success = "کد تایید به شماره {$mobile} ارسال شد. لطفاً کد را وارد کنید.";
    } else {
        $error = "ارسال پیامک ناموفق بود (کد HTTP: {$res['http_code']}). جزئیات خطا را در کادر پایین ببینید.";
    }
}

// مرحله ۲: بررسی کد وارد شده توسط شما
if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'verify_otp') {
    $inputCode = trim((string) ($_POST['otp_code'] ?? ''));
    $pending   = $_SESSION['pending_otp'] ?? null;

    if (!$pending) {
        $error = 'ابتدا درخواست ارسال کد بدهید.';
    } elseif (time() > $pending['expires']) {
        unset($_SESSION['pending_otp']);
        $error = 'کد منقضی شده است. دوباره درخواست بدهید.';
    } elseif ($inputCode === $pending['code']) {
        $_SESSION['logged_in_mobile'] = $pending['mobile'];
        unset($_SESSION['pending_otp']);
        $success = 'ورود با موفقیت انجام شد!';
    } else {
        $error = 'کد وارد شده اشتباه است. دوباره تلاش کنید.';
    }
}

// بازگشت به مرحله شماره موبایل
if (isset($_GET['reset_otp'])) {
    unset($_SESSION['pending_otp']);
    header('Location: ' . strtok($_SERVER['REQUEST_URI'], '?'));
    exit;
}

$isLoggedIn = !empty($_SESSION['logged_in_mobile']);
$hasPending = !empty($_SESSION['pending_otp']);
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <title>تست ورود با پیامک (Pappus OTP)</title>
    <style>
        body { font-family: Tahoma, sans-serif; background: #0f172a; color: #e2e8f0; max-width: 460px; margin: 50px auto; padding: 0 16px; }
        .card { background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 24px; margin-bottom: 16px; }
        h2 { margin: 0 0 14px; color: #c084fc; font-size: 18px; }
        label { display: block; margin: 12px 0 5px; font-size: 13px; color: #cbd5e1; }
        input, select { width: 100%; box-sizing: border-box; padding: 10px; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #fff; font-size: 14px; }
        button { width: 100%; margin-top: 16px; padding: 11px; border: none; border-radius: 8px; background: #9333ea; color: #fff; cursor: pointer; font-weight: bold; font-size: 14px; }
        button:hover { background: #7e22ce; }
        .alert { padding: 10px 12px; border-radius: 8px; margin-bottom: 14px; font-size: 13px; }
        .err { background: #450a0a; border: 1px solid #ef4444; color: #fca5a5; }
        .ok  { background: #052e16; border: 1px solid #22c55e; color: #86efac; }
        .link { display: inline-block; margin-top: 12px; color: #94a3b8; font-size: 12px; text-decoration: none; }
        .link:hover { color: #fff; }
        pre { background: #020617; padding: 12px; border-radius: 8px; overflow-x: auto; direction: ltr; text-align: left; font-size: 11px; color: #38bdf8; margin: 0; }
    </style>
</head>
<body>

<?php if ($error): ?>
    <div class="alert err"><?= htmlspecialchars($error, ENT_QUOTES, 'UTF-8') ?></div>
<?php endif; ?>

<?php if ($success): ?>
    <div class="alert ok"><?= htmlspecialchars($success, ENT_QUOTES, 'UTF-8') ?></div>
<?php endif; ?>

<?php if ($isLoggedIn): ?>
    <div class="card">
        <h2>خوش آمدید! ✅</h2>
        <p style="font-size:14px; line-height:1.8;">
            شما با شماره <strong dir="ltr"><?= htmlspecialchars($_SESSION['logged_in_mobile'], ENT_QUOTES, 'UTF-8') ?></strong> با موفقیت وارد سیستم شدید.
        </p>
        <a href="?logout=1"><button type="button" style="background:#dc2626;">خروج از حساب</button></a>
    </div>

<?php elseif ($hasPending): ?>
    <div class="card">
        <h2>وارد کردن کد تایید</h2>
        <p style="font-size:13px; color:#94a3b8;">
            کد ارسال‌شده به <strong dir="ltr"><?= htmlspecialchars($_SESSION['pending_otp']['mobile'], ENT_QUOTES, 'UTF-8') ?></strong> را وارد کنید:
        </p>
        <form method="post">
            <input type="hidden" name="action" value="verify_otp">
            <label>کد ۵ رقمی:</label>
            <input type="text" name="otp_code" placeholder="مثلاً 48291" dir="ltr" autofocus required>
            <button type="submit">تایید و ورود</button>
        </form>
        <a class="link" href="?reset_otp=1">← تغییر شماره موبایل / ارسال مجدد</a>
    </div>

<?php else: ?>
    <div class="card">
        <h2>ورود با پیامک (Pappus OTP)</h2>
        <form method="post">
            <input type="hidden" name="action" value="send_otp">
            <label>کلید API پاپوس:</label>
            <input type="text" name="pappus_key" value="<?= htmlspecialchars($_SESSION['pappus_key'] ?? '', ENT_QUOTES, 'UTF-8') ?>" placeholder="API Key..." dir="ltr" required>

            <label>نوع هدر احراز هویت:</label>
            <select name="header_type">
                <option value="bearer" <?= (($_SESSION['header_type'] ?? '') === 'bearer') ? 'selected' : '' ?>>Authorization: Bearer</option>
                <option value="x-api-key" <?= (($_SESSION['header_type'] ?? '') === 'x-api-key') ? 'selected' : '' ?>>X-API-Key</option>
            </select>

            <label>شماره موبایل شما:</label>
            <input type="text" name="mobile" placeholder="09123456789" dir="ltr" required>

            <button type="submit">ارسال کد تایید</button>
        </form>
    </div>
<?php endif; ?>

<?php if ($debug !== null): ?>
    <div class="card">
        <h2 style="font-size:14px;">پاسخ خام سرور پاپوس (برای عیب‌یابی)</h2>
        <pre><?= htmlspecialchars(json_encode($debug, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), ENT_QUOTES, 'UTF-8') ?></pre>
    </div>
<?php endif; ?>

</body>
</html>
