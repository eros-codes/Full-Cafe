// Three months of a café that has been taking bookings: customers (some of them regulars), reservations in every
// state, payments and invoices, cancellations and refunds, reviews, site visits and waiter calls - so the
// dashboard, the reports and every list in the admin panel have something to show.
//
//   npm run db:mock
//
// Mock, but not nonsense: a booking sits on a table that fits its guests, never on top of another booking of the
// same table, inside the café's working hours; the price is the café's own price per guest (plus decoration);
// money adds up from payment to invoice to refund, and the reports count it exactly as they count real bookings.
//
// Needs `npm run db:seed` first (settings, working hours, the floor map). Replaces whatever it made before - the
// customers and everything that hangs off them: reservations, payments, invoices, reviews, visits, waiter calls,
// SMS logs and login codes. The menu, the floor map, the settings, the hours, the closures, the games and the
// admin accounts stay as they are.
//
// Refuses to run when NODE_ENV=production, unless DEMO_MODE=true (a public demo, where wiping is the point).
import '../src/timezone.js';
import 'dotenv/config';
import { Prisma, PrismaClient, type ReservationSource, type ReservationStatus } from '@prisma/client';
import { todayKey } from '../src/middleware/site-visit.js';
import { timeToMinutes } from '../src/lib/time.js';

const prisma = new PrismaClient();

const DAYS = 90; // history
const AHEAD = 14; // bookings still to come

// Deterministic "randomness": the same café on every run (only the dates move with today).
let state = 20261210;
const random = () => {
	state = (state * 1103515245 + 12345) % 2147483648;
	return state / 2147483648;
};
const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
const chance = (p: number) => random() < p;
const weighted = <T>(items: ReadonlyArray<readonly [T, number]>): T => {
	const total = items.reduce((sum, [, weight]) => sum + weight, 0);
	let roll = random() * total;
	for (const [item, weight] of items) {
		roll -= weight;
		if (roll <= 0) return item;
	}
	return items[items.length - 1][0];
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = new Date();
const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * MINUTE);
/** Midnight of the café's day `offset` days from today (negative = past). TZ is Asia/Tehran (src/timezone.ts). */
const dayStart = (offset: number) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + offset);

const digits = (length: number) => Array.from({ length }, () => between(0, 9)).join('');
const usedCodes = new Set<string>();
const uniqueCode = (prefix: string, length: number) => {
	for (;;) {
		const code = `${prefix}${digits(length)}`;
		if (!usedCodes.has(code)) {
			usedCodes.add(code);
			return code;
		}
	}
};

const FIRST_NAMES = [
	'علی',
	'محمد',
	'رضا',
	'حسین',
	'مهدی',
	'امیر',
	'سعید',
	'آرش',
	'پویا',
	'نیما',
	'سینا',
	'کیان',
	'بهراد',
	'پارسا',
	'سارا',
	'مریم',
	'زهرا',
	'نرگس',
	'الهام',
	'لیلا',
	'فاطمه',
	'ستاره',
	'نازنین',
	'یاسمن',
	'هستی',
	'آیدا',
	'ترانه',
	'مهسا',
];
const LAST_NAMES = [
	'رضایی',
	'محمدی',
	'حسینی',
	'کریمی',
	'احمدی',
	'جعفری',
	'قاسمی',
	'نوری',
	'صادقی',
	'باقری',
	'اصغرزاده',
	'عباس‌زاده',
	'نجفی',
	'رحیمی',
	'یوسفی',
	'تقی‌زاده',
	'فتحی',
	'آقایی',
	'ثقفی',
	'مرادی',
	'شریفی',
	'کاظمی',
	'ملکی',
	'زارعی',
];
const fullName = () => `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;

const usedPhones = new Set<string>();
const phone = () => {
	for (;;) {
		const number = `09${pick(['12', '14', '19', '35', '36', '01', '02', '21'])}${digits(7)}`;
		if (!usedPhones.has(number)) {
			usedPhones.add(number);
			return number;
		}
	}
};

const NOTES = [
	'لطفاً میز کنار پنجره',
	'یکی از مهمان‌ها با کالسکه می‌آید',
	'ممکن است ده دقیقه دیرتر برسیم',
	'جلسه‌ی کاری؛ جای آرام‌تر اگر ممکن است',
	'صندلی کودک لازم داریم',
	'تولد دوستمان است، لطفاً هماهنگ کنید',
];
const DECORATION_NOTES = ['تولد', 'سالگرد ازدواج', 'خواستگاری', 'تولد ۳۰ سالگی', 'جشن قبولی', 'سورپرایز تولد'];

const REVIEWS: Array<{ text: string; reply?: string }> = [
	{ text: 'فضای پشت‌بام عالی بود، مخصوصاً موقع غروب. حتماً دوباره میایم.', reply: 'خیلی ممنون از لطفتون، منتظرتون هستیم.' },
	{ text: 'لاته‌شون واقعاً خوب بود و برخورد پرسنل هم خیلی گرم.' },
	{ text: 'رزرو آنلاین خیلی راحت بود، میزی که روی نقشه انتخاب کردیم دقیقاً آماده بود.' },
	{ text: 'برای تولد دوستم تزئین گرفتیم، از چیزی که فکر می‌کردم قشنگ‌تر بود.', reply: 'خوشحالیم که شب خوبی بوده، تولدشون مبارک.' },
	{ text: 'غذا خوشمزه بود ولی سرو کمی طول کشید.', reply: 'ممنون که گفتید؛ آخر هفته‌ها نیروی بیشتری گذاشتیم.' },
	{ text: 'موسیقی و نورپردازی خیلی دلنشین بود.' },
	{ text: 'کیک شکلاتی‌شون بی‌نظیره!' },
	{ text: 'قیمت‌ها نسبت به کیفیت منصفانه است.' },
	{ text: 'دکمه‌ی صدا زدن گارسون با QR خیلی کاربردی بود.' },
	{ text: 'جای پارک نزدیک کافه کم است، بقیه‌اش عالی.' },
	{ text: 'بازی‌های گروهی سایت حسابی شبمون رو ساخت.' },
	{ text: 'چای ماسالا و فضای دنج طبقه‌ی پایین رو خیلی دوست داشتم.' },
	{ text: 'برای جلسه‌ی کاری انتخاب خوبی بود، اینترنت هم سریع بود.' },
	{ text: 'صبحانه‌ی آخر هفته‌شون رو از دست ندید.', reply: 'نوش جان، صبحانه‌ی جمعه‌ها از ساعت ۹ سرو می‌شه.' },
	{ text: 'یه بار رزروم رو لغو کردم و پول خیلی سریع برگشت. ممنون.' },
	{ text: 'آیس‌آمریکانو کمی آبکی بود.' },
	{ text: 'پرسنل خیلی مودب و حرفه‌ای بودند.' },
	{ text: 'منوی «انتخاب برای من» جالب بود، دقیقاً چیزی که دوست داشتم پیشنهاد داد.' },
	{ text: 'برای شب یلدا اینجا رو رزرو کردیم، فوق‌العاده بود.' },
	{ text: 'کاش ساعت کاری تا دیروقت‌تر بود.' },
	{ text: 'دسرهاشون عالیه، مخصوصاً چیزکیک.' },
	{ text: 'میزهای کنار پنجره خیلی زود پر می‌شن، زودتر رزرو کنید.' },
	{ text: 'همه‌چیز خوب بود، فقط کمی شلوغ بود.' },
	{ text: 'بهترین کافه‌ی شهر برای دورهمی دوستانه.' },
];

const TRACKED_PAGES = ['/', '/', '/', '/menu', '/menu', '/menu', '/reserve', '/reserve', '/feedback', '/games', '/reserve/track'];

function refuseOnRealCafe() {
	if (process.env.NODE_ENV === 'production' && process.env.DEMO_MODE !== 'true') {
		console.error(
			'db:mock اجرا نشد: NODE_ENV=production است و DEMO_MODE=true نیست. این اسکریپت رزروها، مشتری‌ها و نظرها را پاک می‌کند؛ ' +
				'روی کافه‌ی واقعی هرگز اجرا نشود. (دموی عمومی DEMO_MODE=true دارد.)',
		);
		process.exit(1);
	}
}

type Slot = { tableId: string; from: number; to: number };

async function main() {
	refuseOnRealCafe();

	// ---------- what the café already has ----------
	const tables = await prisma.cafeTable.findMany({ where: { isActive: true, retiredAt: null }, orderBy: { capacity: 'asc' } });
	if (tables.length === 0) {
		console.error('هیچ میزی نیست: اول `npm run db:seed` را اجرا کن.');
		process.exit(1);
	}
	const settings = new Map((await prisma.setting.findMany()).map((s) => [s.key, s.value]));
	const num = (key: string, fallback: number) => {
		const value = Number(settings.get(key));
		return Number.isFinite(value) && value >= 0 ? value : fallback;
	};
	const pricePerGuest = num('pricePerGuest', 100000) || 100000;
	const decorationPrice = num('decorationPrice', 0);
	const buffer = num('cleaningBufferMinutes', 15);
	const reminderBefore = num('reminderBeforeMinutes', 180);
	const minDuration = Math.max(num('minDurationMinutes', 60), 30);
	const maxDuration = Math.max(num('maxDurationMinutes', 240), minDuration);

	const hours = new Map((await prisma.workingHour.findMany()).map((h) => [h.dayOfWeek, h]));
	/** Opening and closing minute of a day (from midnight), or null when the café is closed that day. */
	const openHours = (day: Date): { open: number; close: number } | null => {
		const h = hours.get(day.getDay());
		if (h?.isClosed) return null;
		const open = h ? timeToMinutes(h.opensAt) : 9 * 60;
		let close = h ? timeToMinutes(h.closesAt, { allowEndOfDay: true }) : 21 * 60;
		if (close <= open) close += 24 * 60;
		return { open, close };
	};

	const admins = await prisma.adminUser.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
	const staff = admins.find((a) => a.role !== 'DEVELOPER') ?? admins[0] ?? null;

	// ---------- start from the café alone ----------
	await prisma.$transaction([
		prisma.reservation.deleteMany(), // tables, payments and invoices go with them (onDelete: Cascade)
		prisma.user.deleteMany(),
		prisma.review.deleteMany(),
		prisma.siteVisit.deleteMany(),
		prisma.waiterCall.deleteMany(),
		prisma.smsLog.deleteMany(),
		prisma.otpCode.deleteMany(),
	]);

	// ---------- customers ----------
	// A third are regulars who book again and again; the rest come once or twice.
	const customerCount = 150;
	const customers: Array<{ id: string; name: string; phone: string; weight: number }> = [];
	for (let i = 0; i < customerCount; i++) {
		const name = fullName();
		const user = await prisma.user.create({
			data: { phone: phone(), name, createdAt: addMinutes(dayStart(-DAYS - between(1, 120)), between(9 * 60, 22 * 60)) },
		});
		customers.push({ id: user.id, name, phone: user.phone, weight: i < customerCount / 3 ? 6 : 1 });
	}
	const customerPool = customers.map((c) => [c, c.weight] as const);

	// ---------- reservations ----------
	const taken: Slot[] = [];
	const isFree = (tableId: string, from: number, to: number) =>
		!taken.some((s) => s.tableId === tableId && from < s.to + buffer * MINUTE && s.from < to + buffer * MINUTE);

	const counts = { total: 0, completed: 0, upcoming: 0, cancelled: 0, noShow: 0, expired: 0, action: 0 };
	let revenue = 0;

	for (let offset = -DAYS; offset <= AHEAD; offset++) {
		const day = dayStart(offset);
		const window = openHours(day);
		if (!window) continue;

		// Busier as the café gets known (the trend), busiest on Thursday and Friday, thinner further ahead.
		const weekend = day.getDay() === 4 || day.getDay() === 5;
		const trend = 0.6 + 0.4 * ((offset + DAYS) / DAYS);
		let wanted = Math.round((weekend ? between(11, 17) : between(5, 10)) * Math.min(trend, 1.1));
		if (offset > 0) wanted = Math.round(wanted * Math.max(0.15, 1 - offset / AHEAD));
		if (offset === 0) wanted = Math.max(wanted, 6);

		for (let n = 0; n < wanted; n++) {
			const guests = weighted([
				[2, 40],
				[1, 6],
				[3, 14],
				[4, 18],
				[5, 7],
				[6, 8],
				[8, 4],
			] as const);
			const duration = Math.min(
				maxDuration,
				Math.max(
					minDuration,
					weighted([
						[60, 15],
						[90, 30],
						[120, 35],
						[150, 10],
						[180, 10],
					] as const),
				),
			);
			// Evenings are the café's busy hours.
			const latestStart = window.close - duration;
			if (latestStart < window.open) continue;
			const evening = Math.max(window.open, Math.min(latestStart, 17 * 60));
			const startMinute = chance(0.65) ? between(evening, latestStart) : between(window.open, latestStart);
			const startAt = addMinutes(day, Math.floor(startMinute / 15) * 15);
			const endAt = addMinutes(startAt, duration);
			const from = startAt.getTime();
			const to = endAt.getTime();

			// a free table that fits, not much bigger than needed (any of them, so the busy-table report has a shape)
			const free = tables.filter((t) => t.minGuests <= guests && guests <= t.maxGuests && isFree(t.id, from, to));
			const snug = free.filter((t) => t.capacity <= (free[0]?.capacity ?? 0) + 2);
			const table = snug.length ? pick(snug) : undefined;
			if (!table) continue;

			const source = weighted<ReservationSource>([
				['ONLINE', 70],
				['GUEST', 15],
				['ADMIN_MANUAL', 15],
			]);
			const customer = source === 'ONLINE' ? weighted(customerPool) : null;
			const customerName = customer?.name ?? fullName();
			const customerPhone = customer?.phone ?? phone();

			const past = to < NOW.getTime();
			const started = from < NOW.getTime();
			// booked between two hours and a week ahead, and never in the future
			const leadMinutes = between(120, 7 * 24 * 60);
			const createdAt = new Date(Math.min(from - leadMinutes * MINUTE, NOW.getTime() - between(5, 90) * MINUTE));

			// What became of it.
			let status: ReservationStatus;
			if (!started) {
				status = 'CONFIRMED';
			} else if (!past) {
				status = 'CONFIRMED'; // sitting at the table right now
			} else {
				status = weighted<ReservationStatus>([
					['COMPLETED', 84],
					['NO_SHOW', 5],
					['CANCELLED', 6],
					['EXPIRED', source === 'ADMIN_MANUAL' ? 0 : 5],
				]);
			}
			// A few things waiting for the manager in the last two days: the «نیاز به اقدام» list is never empty.
			let refundPending = false;
			let paymentReview = false;
			if (past && offset >= -2 && offset <= 0 && counts.action < 4 && source !== 'ADMIN_MANUAL' && (offset === -1 || chance(0.35))) {
				const kind = counts.action % 3;
				if (kind === 0)
					status = 'CONFIRMED'; // ended, not marked completed / no-show yet
				else if (kind === 1) {
					status = 'CANCELLED';
					refundPending = true;
				} else {
					status = 'PAYMENT_REVIEW';
					paymentReview = true;
				}
				counts.action++;
			}

			const decorationAmount = decorationPrice > 0 && chance(guests >= 3 ? 0.12 : 0.06) ? decorationPrice : 0;
			const totalAmount = pricePerGuest * guests + decorationAmount;
			const manual = source === 'ADMIN_MANUAL';
			const expired = status === 'EXPIRED';
			const paidAt = addMinutes(createdAt, manual ? 0 : between(1, 6));
			const cancelled = status === 'CANCELLED';

			const payment: Prisma.PaymentCreateWithoutReservationInput = expired
				? {
						amount: totalAmount,
						status: 'FAILED',
						method: 'ZARINPAL',
						provider: 'zarinpal',
						authority: uniqueCode('A0000000000', 25),
						createdAt,
					}
				: manual
					? {
							amount: totalAmount,
							status: cancelled ? 'REFUNDED' : 'PAID',
							method: 'MANUAL',
							provider: 'manual',
							createdAt,
							verifiedAt: createdAt,
						}
					: {
							amount: totalAmount,
							status: paymentReview ? 'REVIEW' : refundPending ? 'REFUND_PENDING' : cancelled ? 'REFUNDED' : 'PAID',
							method: 'ZARINPAL',
							provider: 'zarinpal',
							authority: uniqueCode('A0000000000', 25),
							refId: uniqueCode('', 10),
							createdAt,
							verifiedAt: paidAt,
						};

			await prisma.reservation.create({
				data: {
					trackingCode: uniqueCode('RSV-', 9),
					userId: customer?.id ?? null,
					customerName,
					customerPhone,
					guestCount: guests,
					startAt,
					endAt,
					durationMinutes: duration,
					status,
					source,
					holdExpiresAt: manual ? null : addMinutes(createdAt, num('holdMinutes', 10)),
					pricePerGuest,
					totalAmount,
					paidAmount: expired ? 0 : totalAmount,
					refundStatus: refundPending ? 'PENDING' : cancelled ? 'DONE' : 'NONE',
					decorationAmount,
					decorationNote: decorationAmount ? pick(DECORATION_NOTES) : null,
					notes: chance(0.12) ? pick(NOTES) : null,
					reminderSentAt:
						!expired && !cancelled && from - reminderBefore * MINUTE < NOW.getTime() && from - reminderBefore * MINUTE > createdAt.getTime()
							? new Date(from - reminderBefore * MINUTE)
							: null,
					createdAt,
					updatedAt: past ? endAt : createdAt,
					tables: { create: [{ tableId: table.id }] },
					payments: { create: [payment] },
					// paid bookings have an invoice (a refused / expired payment never got one)
					...(expired || paymentReview ? {} : { invoice: { create: { number: uniqueCode('INV-', 9), totalAmount, createdAt: paidAt } } }),
				},
			});

			// a cancelled or expired booking frees its table again
			if (!cancelled && !expired) taken.push({ tableId: table.id, from, to });
			counts.total++;
			if (status === 'COMPLETED') counts.completed++;
			if (status === 'CONFIRMED' && started === false) counts.upcoming++;
			if (cancelled) counts.cancelled++;
			if (status === 'NO_SHOW') counts.noShow++;
			if (expired) counts.expired++;
			if (!expired && !cancelled && !paymentReview) revenue += totalAmount;
		}
	}

	// ---------- site visits (one row per visitor per day) ----------
	let visitRows = 0;
	for (let offset = -DAYS; offset <= 0; offset++) {
		const day = dayStart(offset);
		const weekend = day.getDay() === 4 || day.getDay() === 5;
		const trend = 0.5 + 0.5 * ((offset + DAYS) / DAYS);
		let visitors = Math.round((weekend ? between(90, 160) : between(45, 110)) * trend);
		// today only so far
		if (offset === 0) visitors = Math.round((visitors * Math.min(14, Math.max(1, NOW.getHours() - 7))) / 14);
		const key = todayKey(addMinutes(day, 12 * 60));
		const rows: Prisma.SiteVisitCreateManyInput[] = [];
		for (let v = 0; v < visitors; v++) {
			const at = addMinutes(day, between(8 * 60, 23 * 60));
			if (at > NOW) continue;
			rows.push({
				visitDate: key,
				visitorHash: `${digits(8)}${v.toString(16).padStart(6, '0')}`,
				page: pick(TRACKED_PAGES),
				createdAt: at,
			});
		}
		await prisma.siteVisit.createMany({ data: rows, skipDuplicates: true });
		visitRows += rows.length;
	}

	// ---------- reviews ----------
	let pendingReviews = 0;
	for (const [i, review] of REVIEWS.entries()) {
		const createdAt = addMinutes(dayStart(-between(0, DAYS)), between(10 * 60, 23 * 60));
		if (createdAt > NOW) createdAt.setTime(NOW.getTime() - between(1, 5) * HOUR);
		// the newest few wait for approval, so «نظرهای در انتظار» is not empty
		const visible = i >= 4 && !chance(0.08);
		if (!visible) pendingReviews++;
		await prisma.review.create({
			data: {
				name: chance(0.85) ? pick(FIRST_NAMES) : null,
				text: review.text,
				reply: visible ? (review.reply ?? null) : null,
				visible,
				createdAt,
				updatedAt: createdAt,
				updatedById: visible && review.reply && staff ? staff.id : null,
			},
		});
	}

	// ---------- waiter calls (the last 30 days) ----------
	let calls = 0;
	for (let offset = -30; offset <= 0; offset++) {
		const day = dayStart(offset);
		const window = openHours(day);
		if (!window) continue;
		const howMany = between(4, day.getDay() === 4 || day.getDay() === 5 ? 18 : 10);
		const rows: Prisma.WaiterCallCreateManyInput[] = [];
		for (let c = 0; c < howMany; c++) {
			const createdAt = addMinutes(day, between(window.open, window.close - 10));
			if (createdAt > addMinutes(NOW, -15)) continue;
			const cancelledCall = chance(0.07);
			rows.push({
				tableId: pick(tables).id,
				kind: chance(0.35) ? 'BILL' : 'WAITER',
				status: cancelledCall ? 'CANCELLED' : 'DONE',
				createdAt,
				handledAt: addMinutes(createdAt, between(1, 7)),
				handledById: cancelledCall ? null : (staff?.id ?? null),
			});
		}
		await prisma.waiterCall.createMany({ data: rows });
		calls += rows.length;
	}

	// ---------- summary ----------
	const fmt = (n: number) => n.toLocaleString('en-US');
	console.log(`Mock café ready (last ${DAYS} days, next ${AHEAD}):`);
	console.log(`  customers ${customers.length}`);
	console.log(
		`  reservations ${fmt(counts.total)}: ${fmt(counts.completed)} completed, ${fmt(counts.upcoming)} upcoming, ` +
			`${fmt(counts.noShow)} no-show, ${fmt(counts.cancelled)} cancelled, ${fmt(counts.expired)} expired holds`,
	);
	console.log(`  waiting for the manager: ${counts.action}`);
	console.log(`  revenue ${fmt(revenue)} toman`);
	console.log(`  ${fmt(visitRows)} site visits, ${REVIEWS.length} reviews (${pendingReviews} waiting), ${fmt(calls)} waiter calls`);
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => prisma.$disconnect());
