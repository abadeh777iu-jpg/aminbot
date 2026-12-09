// server.js — پورت ۱:۱ فایل index.php به Node.js (بدون هیچ وابستگی خارجی)
// برای اجرا:  node server.js   →   http://localhost:8000
// رفتار، پیام‌ها، HTML/CSS و ساختار پاسخ عیب‌یابی دقیقاً مثل نسخه PHP است.

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const querystring = require('querystring');

const PORT = process.env.PORT || 8000;
const HOST = '0.0.0.0';
const PAPPUS_URL = 'https://my.pappus.ir/api/v1/otp';

// ---------- سشن (معادل session_start در PHP) ----------
const sessions = new Map(); // sid -> data object

function newSid() {
    return crypto.randomBytes(16).toString('hex');
}

function parseCookies(req) {
    const out = {};
    const header = req.headers.cookie || '';
    for (const part of header.split(';')) {
        const i = part.indexOf('=');
        if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    }
    return out;
}

// برمی‌گرداند { sid, data } و در صورت نیاز کوکی را ست می‌کند
function getSession(req, res) {
    const cookies = parseCookies(req);
    let sid = cookies.PHPSESSID;
    if (!sid || !sessions.has(sid)) {
        sid = newSid();
        sessions.set(sid, {});
        res.setHeader('Set-Cookie', `PHPSESSID=${sid}; Path=/; HttpOnly`);
    }
    return { sid, data: sessions.get(sid) };
}

// ---------- معادل http_post_json در PHP ----------
function httpPostJson(url, payload, headers = {}) {
    return new Promise((resolve) => {
        const body = JSON.stringify(payload);
        const u = new URL(url);
        const req = https.request(
            {
                hostname: u.hostname,
                path: u.pathname + u.search,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'Content-Length': Buffer.byteLength(body),
                    ...headers,
                },
                timeout: 20000,
            },
            (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (c) => (data += c));
                res.on('end', () => {
                    let json = null;
                    try { json = JSON.parse(data); } catch { json = null; }
                    resolve({ http_code: res.statusCode || 0, curl_err: null, json, raw: data });
                });
            }
        );
        req.on('timeout', () => req.destroy(new Error('Connection timed out')));
        req.on('error', (e) =>
            resolve({ http_code: 0, curl_err: e.message || String(e), json: null, raw: false })
        );
        req.write(body);
        req.end();
    });
}

// ---------- escape معادل htmlspecialchars(..., ENT_QUOTES, 'UTF-8') ----------
function esc(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// ---------- رندر HTML (دقیقاً مثل قالب PHP) ----------
function render({ error, success, debug, session }) {
    const isLoggedIn = !!session.logged_in_mobile;
    const hasPending = !!session.pending_otp;

    let main = '';
    if (isLoggedIn) {
        main = `
    <div class="card">
        <h2>خوش آمدید! ✅</h2>
        <p style="font-size:14px; line-height:1.8;">
            شما با شماره <strong dir="ltr">${esc(session.logged_in_mobile)}</strong> با موفقیت وارد سیستم شدید.
        </p>
        <a href="?logout=1"><button type="button" style="background:#dc2626;">خروج از حساب</button></a>
    </div>`;
    } else if (hasPending) {
        main = `
    <div class="card">
        <h2>وارد کردن کد تایید</h2>
        <p style="font-size:13px; color:#94a3b8;">
            کد ارسال‌شده به <strong dir="ltr">${esc(session.pending_otp.mobile)}</strong> را وارد کنید:
        </p>
        <form method="post">
            <input type="hidden" name="action" value="verify_otp">
            <label>کد ۵ رقمی:</label>
            <input type="text" name="otp_code" placeholder="مثلاً 48291" dir="ltr" autofocus required>
            <button type="submit">تایید و ورود</button>
        </form>
        <a class="link" href="?reset_otp=1">← تغییر شماره موبایل / ارسال مجدد</a>
    </div>`;
    } else {
        const bearerSel = session.header_type === 'bearer' ? 'selected' : '';
        const xApiSel = session.header_type === 'x-api-key' ? 'selected' : '';
        main = `
    <div class="card">
        <h2>ورود با پیامک (Pappus OTP)</h2>
        <form method="post">
            <input type="hidden" name="action" value="send_otp">
            <label>کلید API پاپوس:</label>
            <input type="text" name="pappus_key" value="${esc(session.pappus_key ?? '')}" placeholder="API Key..." dir="ltr" required>

            <label>نوع هدر احراز هویت:</label>
            <select name="header_type">
                <option value="bearer" ${bearerSel}>Authorization: Bearer</option>
                <option value="x-api-key" ${xApiSel}>X-API-Key</option>
            </select>

            <label>شماره موبایل شما:</label>
            <input type="text" name="mobile" placeholder="09123456789" dir="ltr" required>

            <button type="submit">ارسال کد تایید</button>
        </form>
    </div>`;
    }

    const debugBox = debug !== null && debug !== undefined
        ? `
    <div class="card">
        <h2 style="font-size:14px;">پاسخ خام سرور پاپوس (برای عیب‌یابی)</h2>
        <pre>${esc(JSON.stringify(debug, null, 4))}</pre>
    </div>`
        : '';

    return `<!DOCTYPE html>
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
${error ? `    <div class="alert err">${esc(error)}</div>\n` : ''}${success ? `    <div class="alert ok">${esc(success)}</div>\n` : ''}${main}
${debugBox}
</body>
</html>`;
}

// ---------- خواندن بدنه فرم ----------
function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on('data', (c) => {
            size += c.length;
            if (size > 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
            chunks.push(c);
        });
        req.on('end', () => resolve(querystring.parse(Buffer.concat(chunks).toString('utf8'))));
        req.on('error', reject);
    });
}

// ---------- سرور ----------
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        const { sid, data: session } = getSession(req, res);

        let error = null;
        let success = null;
        let debug = null;

        // خروج از حساب
        if (url.searchParams.has('logout')) {
            sessions.delete(sid);
            res.writeHead(302, { Location: url.pathname });
            res.end();
            return;
        }

        // مرحله ۱: ارسال درخواست کد OTP واقعی به پاپوس
        if (req.method === 'POST') {
            const post = await readBody(req);

            if ((post.action ?? '') === 'send_otp') {
                const apiKey = String(post.pappus_key ?? '').trim();
                const headerType = post.header_type ?? 'bearer';
                const mobile = String(post.mobile ?? '').trim();

                session.pappus_key = apiKey;
                session.header_type = headerType;

                const code = String(crypto.randomInt(10000, 100000));
                const authHeader = headerType === 'x-api-key'
                    ? { 'X-API-Key': apiKey }
                    : { Authorization: `Bearer ${apiKey}` };

                const result = await httpPostJson(PAPPUS_URL, { mobile, code }, authHeader);
                debug = result;

                if (result.http_code >= 200 && result.http_code < 300) {
                    session.pending_otp = {
                        mobile,
                        code,
                        expires: Math.floor(Date.now() / 1000) + 180,
                    };
                    success = `کد تایید به شماره ${mobile} ارسال شد. لطفاً کد را وارد کنید.`;
                } else {
                    error = `ارسال پیامک ناموفق بود (کد HTTP: ${result.http_code}). جزئیات خطا را در کادر پایین ببینید.`;
                }
            }

            // مرحله ۲: بررسی کد وارد شده توسط شما
            if ((post.action ?? '') === 'verify_otp') {
                const inputCode = String(post.otp_code ?? '').trim();
                const pending = session.pending_otp ?? null;

                if (!pending) {
                    error = 'ابتدا درخواست ارسال کد بدهید.';
                } else if (Math.floor(Date.now() / 1000) > pending.expires) {
                    delete session.pending_otp;
                    error = 'کد منقضی شده است. دوباره درخواست بدهید.';
                } else if (inputCode === pending.code) {
                    session.logged_in_mobile = pending.mobile;
                    delete session.pending_otp;
                    success = 'ورود با موفقیت انجام شد!';
                } else {
                    error = 'کد وارد شده اشتباه است. دوباره تلاش کنید.';
                }
            }
        }

        // بازگشت به مرحله شماره موبایل
        if (url.searchParams.has('reset_otp')) {
            delete session.pending_otp;
            res.writeHead(302, { Location: url.pathname });
            res.end();
            return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=UTF-8' });
        res.end(render({ error, success, debug, session }));
    } catch (e) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=UTF-8' });
        res.end('Internal Server Error: ' + e.message);
    }
});

server.listen(PORT, HOST, () => {
    console.log(`Pappus OTP test running at http://${HOST}:${PORT}`);
});
