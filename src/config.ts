import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';
// A public demo (a portfolio or a client preview): production in every other way, but SMS codes are printed
// to the server log (SMS_MODE="console") and payments go to the Zarinpal sandbox. Never set on a real café.
const isDemo = process.env.DEMO_MODE === 'true';

if (isProd && (!process.env.JWT_SECRET || !process.env.ADMIN_JWT_SECRET)) {
	throw new Error('JWT_SECRET و ADMIN_JWT_SECRET باید در production تنظیم شوند؛ اجرا با مقدار پیش‌فرض مجاز نیست.');
}
if (isProd && !isDemo && !process.env.ZARINPAL_MERCHANT_ID) {
	throw new Error('ZARINPAL_MERCHANT_ID باید در production تنظیم شود.');
}
if (isProd && !isDemo && process.env.PAYMENT_MODE !== 'live') {
	throw new Error('در production باید PAYMENT_MODE="live" تنظیم شود؛ وگرنه پرداخت‌ها به درگاه آزمایشی می‌روند و پولی دریافت نمی‌شود.');
}
if (isProd && !isDemo && process.env.SMS_MODE === 'console') {
	throw new Error('در production نباید SMS_MODE="console" باشد؛ در این حالت هیچ پیامکی ارسال نمی‌شود.');
}
if (isProd && !process.env.DATABASE_URL) {
	throw new Error('DATABASE_URL باید در production تنظیم شود.');
}
if (isProd && !process.env.APP_URL) {
	throw new Error(
		'APP_URL باید در production تنظیم شود؛ وگرنه آدرس بازگشت از درگاه پرداخت به localhost اشاره می‌کند و پرداخت‌ها هرگز تایید نمی‌شوند.',
	);
}
if (isProd && process.env.APP_URL?.startsWith('http://')) {
	console.warn('⚠️  هشدار: APP_URL روی http تنظیم شده؛ برای درگاه پرداخت و کوکی‌های secure باید https باشد.');
}
if (isProd && isDemo) {
	console.warn('⚠️  DEMO_MODE=true: پیامک‌ها فقط در لاگ چاپ می‌شوند و پرداخت به درگاه آزمایشی می‌رود. برای کافه‌ی واقعی این خط را حذف کن.');
}
// حتی خارج از production هم اگه از کلید پیش‌فرض استفاده می‌شه، باید واضح دیده بشه
if (!process.env.JWT_SECRET || !process.env.ADMIN_JWT_SECRET) {
	console.warn('⚠️  هشدار: کلیدهای JWT پیش‌فرض در حال استفاده‌اند. این حالت فقط برای توسعه‌ی محلی امنه.');
}
for (const key of ['JWT_SECRET', 'ADMIN_JWT_SECRET'] as const) {
	const value = process.env[key];
	if (value && value.length < 32) {
		console.warn(`⚠️  هشدار: ${key} کوتاه‌تر از ۳۲ کاراکتره و به‌راحتی قابل حدس زدنه.`);
	}
}

export const config = {
	port: Number.isInteger(Number(process.env.PORT)) && Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 3000,
	nodeEnv: process.env.NODE_ENV || 'development',
	appUrl: process.env.APP_URL || 'http://localhost:3000',
	jwtSecret: process.env.JWT_SECRET || 'dev-user-secret-change-me',
	adminJwtSecret: process.env.ADMIN_JWT_SECRET || 'dev-admin-secret-change-me',
	smsMode: process.env.SMS_MODE || 'console',
	paymentMode: (process.env.PAYMENT_MODE === 'live' ? 'live' : 'sandbox') as 'live' | 'sandbox',
	zarinpalMerchantId: process.env.ZARINPAL_MERCHANT_ID || '',
	isProd,
	isDemo,
	isTest: process.env.NODE_ENV === 'test',
	/**
	 * How many proxies stand in front of the app (nginx = 1, Cloudflare + nginx = 2). req.ip, and with it every
	 * rate limit, depends on it: one too few and all visitors share the proxy's IP (one visitor's limit blocks
	 * everyone); one too many and a visitor can fake their IP. Only used in production.
	 */
	trustProxyHops: (() => {
		const hops = Number(process.env.TRUST_PROXY ?? 1);
		return Number.isInteger(hops) && hops >= 0 ? hops : 1;
	})(),
} as const;
