/*
 * تعریف موجودیت‌های داده.
 * فرم‌ها، جدول‌ها، ورود/خروج CSV و کنترل وابستگی‌ها همه از همین تعریف ساخته می‌شوند؛
 * برای افزودن یک موجودیت یا فیلد جدید کافی است این فایل را تغییر دهید.
 *
 * انواع فیلد: text, textarea, number, money, percent, select, ref, bool, color, date (شمسی), period (ماه شمسی)
 */
(function (IBP) {
  'use strict';

  var UOMS = ['عدد', 'کارتن', 'بسته', 'کیسه', 'حلب', 'کیلوگرم', 'گرم', 'تن', 'لیتر', 'متر', 'متر مربع', 'رول', 'شیت', 'دستگاه', 'ست', 'جفت', 'بطری', 'قوطی'];
  var LIFECYCLE = ['معرفی', 'رشد', 'بلوغ', 'افول', 'توقف'];
  var ABC = ['A', 'B', 'C'];
  var XYZ = ['X', 'Y', 'Z'];

  var ENTITIES = {
    /* ------------------------------ ساختار سازمان ------------------------------ */
    plants: {
      label: 'کارخانه‌ها', single: 'کارخانه', group: 'org', icon: 'factory',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام کارخانه', type: 'text', required: true },
        { key: 'city', label: 'شهر', type: 'text' },
        { key: 'workingDays', label: 'روز کاری در ماه', type: 'number', min: 1, max: 31, default: 25 },
        { key: 'active', label: 'فعال', type: 'bool', default: true }
      ]
    },
    warehouses: {
      label: 'انبارها', single: 'انبار', group: 'org', icon: 'warehouse',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام انبار', type: 'text', required: true },
        { key: 'plantId', label: 'کارخانه', type: 'ref', ref: 'plants', required: true },
        { key: 'type', label: 'نوع', type: 'select', options: ['محصول نهایی', 'مواد اولیه', 'بسته‌بندی', 'توزیع'], required: true },
        { key: 'capacity', label: 'ظرفیت (پالت)', type: 'number', min: 0 },
        { key: 'capacityTons', label: 'ظرفیت (تن)', type: 'number', min: 0, hint: 'برای سیلو و انبار فله؛ برنامه خرید و تولید از این سقف بیشتر انبار نمی‌کند' }
      ]
    },
    resources: {
      label: 'خطوط و منابع تولید', single: 'منبع تولید', group: 'org', icon: 'gear',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام خط / ماشین', type: 'text', required: true },
        { key: 'plantId', label: 'کارخانه', type: 'ref', ref: 'plants', required: true },
        { key: 'type', label: 'نوع منبع', type: 'select', options: ['خط تولید', 'ماشین', 'نیروی انسانی', 'بسته‌بندی', 'آزمایشگاه'], default: 'خط تولید' },
        { key: 'shifts', label: 'تعداد شیفت', type: 'number', min: 1, max: 3, default: 2 },
        { key: 'hoursPerShift', label: 'ساعت هر شیفت', type: 'number', min: 1, max: 12, default: 8 },
        { key: 'efficiency', label: 'راندمان (OEE)', type: 'percent', min: 0, max: 1, default: 0.85 },
        { key: 'costPerHour', label: 'هزینه هر ساعت', type: 'money', min: 0 },
        { key: 'inputTonsPerHour', label: 'ظرفیت ورودی (تن ماده در ساعت)', type: 'number', min: 0, digits: 2, hint: 'برای آسیاب و پرس: ظرفیت بر حسب تن ماده ورودی؛ نرخ تولید هر محصول از جدول بازدهی محاسبه می‌شود' }
      ]
    },

    /* ------------------------------ محصول ------------------------------ */
    families: {
      label: 'خانواده‌های محصول', single: 'خانواده محصول', group: 'product', icon: 'layers',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام خانواده', type: 'text', required: true },
        { key: 'color', label: 'رنگ', type: 'color', default: '#2a78d6' },
        { key: 'description', label: 'توضیحات', type: 'textarea' }
      ]
    },
    products: {
      label: 'محصولات (SKU)', single: 'محصول', group: 'product', icon: 'box',
      fields: [
        { key: 'code', label: 'کد کالا', type: 'text', required: true, unique: true, width: 100 },
        { key: 'name', label: 'نام محصول', type: 'text', required: true },
        { key: 'familyId', label: 'خانواده', type: 'ref', ref: 'families', required: true },
        { key: 'plantId', label: 'کارخانه تولیدکننده', type: 'ref', ref: 'plants', required: true },
        { key: 'uom', label: 'واحد', type: 'select', options: UOMS, default: 'عدد' },
        { key: 'unitWeightKg', label: 'وزن خالص هر واحد (کیلوگرم)', type: 'number', min: 0, digits: 3, hint: 'برای محاسبه تناژ برنامه' },
        { key: 'unitPrice', label: 'قیمت فروش واحد', type: 'money', min: 0, required: true },
        { key: 'unitCost', label: 'بهای تمام‌شده واحد', type: 'money', min: 0, required: true },
        { key: 'lifecycle', label: 'چرخه عمر', type: 'select', options: LIFECYCLE, default: 'بلوغ' },
        { key: 'abc', label: 'کلاس ABC', type: 'select', options: ABC, hint: 'بر اساس سهم فروش' },
        { key: 'xyz', label: 'کلاس XYZ', type: 'select', options: XYZ, hint: 'بر اساس نوسان تقاضا' },
        { key: 'safetyStockDays', label: 'ذخیره اطمینان (روز)', type: 'number', min: 0, default: 15 },
        { key: 'batchSize', label: 'اندازه بچ تولید', type: 'number', min: 0 },
        { key: 'shelfLifeDays', label: 'ماندگاری (روز)', type: 'number', min: 0 },
        { key: 'launchDate', label: 'تاریخ معرفی', type: 'date' },
        { key: 'phaseOutDate', label: 'تاریخ توقف برنامه‌ریزی‌شده', type: 'date', hint: 'برای محصولاتی که از سبد خارج می‌شوند' },
        { key: 'successorId', label: 'محصول جایگزین', type: 'ref', ref: 'products', hint: 'تقاضای محصول در حال حذف به این محصول منتقل می‌شود' },
        { key: 'likeProductId', label: 'محصول مشابه (برای محصول جدید)', type: 'ref', ref: 'products', hint: 'پیش‌بینی محصول جدید بدون سابقه از فروش این محصول ساخته می‌شود' },
        { key: 'likeRatio', label: 'نسبت به محصول مشابه', type: 'percent', min: 0, max: 5, default: 1 },
        { key: 'rampMonths', label: 'ماه‌های رسیدن به فروش کامل', type: 'number', min: 0, max: 24, default: 3 },
        { key: 'intercompany', label: 'فروش درون‌گروهی', type: 'bool', default: false, hint: 'محصولی که به شرکت‌های دیگر هلدینگ فروخته می‌شود' },
        { key: 'active', label: 'فعال', type: 'bool', default: true }
      ]
    },
    routings: {
      naturalKey: ['productId', 'resourceId'],
      label: 'مسیر تولید (Routing)', single: 'مسیر تولید', group: 'product', icon: 'route',
      display: function (r, S) { return S.name('products', r.productId) + ' ← ' + S.name('resources', r.resourceId); },
      fields: [
        { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', required: true },
        { key: 'resourceId', label: 'منبع تولید', type: 'ref', ref: 'resources', required: true },
        { key: 'unitsPerHour', label: 'نرخ تولید (واحد در ساعت)', type: 'number', min: 0, required: true },
        { key: 'setupHours', label: 'زمان راه‌اندازی (ساعت)', type: 'number', min: 0, default: 0 },
        { key: 'priority', label: 'اولویت', type: 'number', min: 1, default: 1, hint: '۱ = خط اصلی' }
      ]
    },

    /* ------------------------------ تأمین ------------------------------ */
    suppliers: {
      label: 'تأمین‌کنندگان', single: 'تأمین‌کننده', group: 'supply', icon: 'truck',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام تأمین‌کننده', type: 'text', required: true },
        { key: 'city', label: 'شهر / کشور', type: 'text' },
        { key: 'leadTimeDays', label: 'زمان تحویل (روز)', type: 'number', min: 0, default: 14 },
        { key: 'reliability', label: 'تحویل به‌موقع', type: 'percent', min: 0, max: 1, default: 0.9 },
        { key: 'isImport', label: 'وارداتی', type: 'bool', default: false },
        { key: 'advancePct', label: 'پیش‌پرداخت هنگام سفارش', type: 'percent', min: 0, max: 1, default: 0, hint: 'بخشی از مبلغ خرید که هنگام ثبت سفارش پرداخت می‌شود' },
        { key: 'paymentDays', label: 'مهلت پرداخت پس از تحویل (روز)', type: 'number', min: 0, default: 30, hint: 'باقی‌مانده مبلغ چند روز پس از تحویل کالا پرداخت می‌شود' }
      ]
    },
    materials: {
      label: 'مواد اولیه و بسته‌بندی', single: 'ماده', group: 'supply', icon: 'flask',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 100 },
        { key: 'name', label: 'نام ماده', type: 'text', required: true },
        { key: 'type', label: 'نوع', type: 'select', options: ['مواد اولیه', 'بسته‌بندی', 'قطعه', 'نیمه‌ساخته', 'مصرفی'], required: true },
        { key: 'uom', label: 'واحد', type: 'select', options: UOMS, default: 'کیلوگرم' },
        { key: 'unitCost', label: 'قیمت خرید واحد', type: 'money', min: 0, required: true },
        { key: 'supplierId', label: 'تأمین‌کننده اصلی', type: 'ref', ref: 'suppliers' },
        { key: 'internalCompany', label: 'کد شرکت تأمین‌کننده درون‌گروهی', type: 'text', hint: 'اگر این ماده از شرکت دیگر هلدینگ تأمین می‌شود' },
        { key: 'internalProductCode', label: 'کد کالا در شرکت تأمین‌کننده', type: 'text' },
        { key: 'leadTimeDays', label: 'زمان تأمین (روز)', type: 'number', min: 0, default: 14 },
        { key: 'leadTimeStdDays', label: 'انحراف معیار زمان تأمین (روز)', type: 'number', min: 0, default: 0, hint: 'نوسان زمان تحویل؛ در ذخیره اطمینان لحاظ می‌شود' },
        { key: 'moq', label: 'حداقل سفارش (MOQ)', type: 'number', min: 0, hint: 'کمترین مقدار هر سفارش؛ سفارش کمتر از این مقدار به MOQ افزایش می‌یابد' },
        { key: 'orderMultiple', label: 'مضرب سفارش', type: 'number', min: 0, hint: 'مقدار سفارش به مضرب این عدد گرد می‌شود (مثلاً ظرفیت کامیون یا پالت)؛ خالی = بدون گرد کردن' },
        { key: 'reviewDays', label: 'دوره بازبینی سفارش (روز)', type: 'number', min: 0, hint: 'هر چند روز یک بار سفارش این ماده بررسی می‌شود؛ خالی = از تنظیمات' },
        { key: 'safetyStockDays', label: 'ذخیره اطمینان (روز)', type: 'number', min: 0, default: 20, hint: 'فقط اگر روش ذخیره اطمینان «روز ثابت» باشد' },
        { key: 'isKey', label: 'ماده کلیدی (مبنای برنامه)', type: 'bool', default: false, hint: 'مثل ذرت، گندم، جوانه یا روغن خام؛ برنامه شرکت‌های ماده‌محور از موجودی این مواد شروع می‌شود' },
        { key: 'madeFromId', label: 'تولید داخلی از ماده', type: 'ref', ref: 'materials', hint: 'برای مواد نیمه‌ساخته؛ مثلاً آرد که از گندم در همین شرکت تولید می‌شود' },
        { key: 'madeFromRatio', label: 'مصرف ماده مبنا برای یک واحد', type: 'number', min: 0, digits: 3, hint: 'مثلاً ۱٫۳۳ کیلوگرم گندم برای هر کیلوگرم آرد' }
      ]
    },
    bom: {
      naturalKey: ['productId', 'materialId'],
      label: 'فهرست مواد (BOM)', single: 'ردیف BOM', group: 'supply', icon: 'list',
      display: function (r, S) { return S.name('products', r.productId) + ' ← ' + S.name('materials', r.materialId); },
      fields: [
        { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', required: true },
        { key: 'materialId', label: 'ماده / قطعه', type: 'ref', ref: 'materials', required: true },
        { key: 'qtyPer', label: 'مقدار برای یک واحد محصول', type: 'number', min: 0, required: true, digits: 4 },
        { key: 'scrap', label: 'ضایعات', type: 'percent', min: 0, max: 1, default: 0.02 }
      ]
    },

    /* ------------------------------ بازار ------------------------------ */
    channels: {
      label: 'کانال‌های فروش', single: 'کانال فروش', group: 'market', icon: 'share',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام کانال', type: 'text', required: true },
        { key: 'discount', label: 'تخفیف میانگین', type: 'percent', min: 0, max: 1, default: 0 },
        { key: 'internal', label: 'درون‌گروهی', type: 'bool', default: false, hint: 'فروش به شرکت‌های هلدینگ' }
      ]
    },
    regions: {
      label: 'مناطق فروش', single: 'منطقه', group: 'market', icon: 'map',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام منطقه', type: 'text', required: true },
        { key: 'manager', label: 'مدیر منطقه', type: 'text' }
      ]
    },
    customers: {
      label: 'مشتریان', single: 'مشتری', group: 'market', icon: 'users',
      fields: [
        { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
        { key: 'name', label: 'نام مشتری', type: 'text', required: true },
        { key: 'channelId', label: 'کانال', type: 'ref', ref: 'channels', required: true },
        { key: 'regionId', label: 'منطقه', type: 'ref', ref: 'regions', required: true },
        { key: 'tier', label: 'سطح مشتری', type: 'select', options: ['کلیدی', 'مهم', 'عادی'], default: 'عادی' },
        { key: 'creditLimit', label: 'سقف اعتبار', type: 'money', min: 0 },
        { key: 'paymentDays', label: 'مهلت پرداخت (روز)', type: 'number', min: 0, default: 30 }
      ]
    },

    /* ------------------------------ داده‌های عملیاتی ------------------------------ */
    salesActuals: {
      naturalKey: ['period', 'productId', 'customerId'],
      label: 'فروش واقعی', single: 'رکورد فروش', group: 'txn', icon: 'chart', heavy: true,
      display: function (r, S) { return IBP.jalali.label(r.period) + ' / ' + S.name('products', r.productId); },
      fields: [
        { key: 'period', label: 'دوره', type: 'period', required: true, width: 110 },
        { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', required: true },
        { key: 'customerId', label: 'مشتری', type: 'ref', ref: 'customers', hint: 'اختیاری؛ اگر فروش به تفکیک مشتری ندارید خالی بگذارید' },
        { key: 'qty', label: 'مقدار', type: 'number', required: true, hint: 'برگشت از فروش با عدد منفی' },
        { key: 'revenue', label: 'مبلغ فروش', type: 'money', required: true },
        { key: 'stockout', label: 'کمبود موجودی در این ماه', type: 'bool', default: false, hint: 'اگر فروش به‌دلیل نبود کالا کم بوده؛ در پیش‌بینی از فروش اصلاح‌شده استفاده می‌شود' },
        { key: 'adjustedQty', label: 'فروش اصلاح‌شده (تقاضای واقعی)', type: 'number', min: 0, hint: 'برای ماه‌های کمبود یا فروش استثنایی؛ خالی = همان مقدار فروش' }
      ]
    },
    forecasts: {
      naturalKey: ['version', 'cycle', 'period', 'productId'],
      label: 'پیش‌بینی تقاضا', single: 'رکورد پیش‌بینی', group: 'txn', icon: 'trend', heavy: true,
      display: function (r, S) { return IBP.jalali.label(r.period) + ' / ' + S.name('products', r.productId); },
      fields: [
        { key: 'version', label: 'نسخه', type: 'select', options: ['آماری', 'فروش', 'بازاریابی', 'اجماعی', 'تأییدشده'], required: true },
        { key: 'cycle', label: 'چرخه', type: 'period', required: true, hint: 'ماهی که پیش‌بینی در آن ثبت شده' },
        { key: 'period', label: 'دوره', type: 'period', required: true },
        { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', required: true },
        { key: 'qty', label: 'مقدار', type: 'number', min: 0, required: true },
        { key: 'revenue', label: 'مبلغ', type: 'money', min: 0 },
        { key: 'lo', label: 'حد پایین (۸۰٪)', type: 'number', min: 0 },
        { key: 'hi', label: 'حد بالا (۸۰٪)', type: 'number', min: 0 },
        { key: 'method', label: 'روش', type: 'text' }
      ]
    },
    budgets: {
      naturalKey: ['period', 'productId'],
      label: 'بودجه فروش', single: 'رکورد بودجه', group: 'txn', icon: 'target', heavy: true,
      display: function (r, S) { return IBP.jalali.label(r.period) + ' / ' + S.name('products', r.productId); },
      fields: [
        { key: 'period', label: 'دوره', type: 'period', required: true },
        { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', required: true },
        { key: 'qty', label: 'مقدار', type: 'number', min: 0, required: true },
        { key: 'revenue', label: 'مبلغ', type: 'money', min: 0, required: true }
      ]
    },
    inventory: {
      naturalKey: ['productId', 'warehouseId'],
      label: 'موجودی محصول', single: 'رکورد موجودی', group: 'txn', icon: 'stack',
      display: function (r, S) { return S.name('products', r.productId) + ' / ' + S.name('warehouses', r.warehouseId); },
      fields: [
        { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', required: true },
        { key: 'warehouseId', label: 'انبار', type: 'ref', ref: 'warehouses', required: true },
        { key: 'qty', label: 'موجودی', type: 'number', min: 0, required: true },
        { key: 'asOf', label: 'تاریخ موجودی', type: 'date' }
      ]
    },
    materialInventory: {
      naturalKey: ['materialId', 'warehouseId'],
      label: 'موجودی مواد', single: 'رکورد موجودی مواد', group: 'txn', icon: 'stack',
      display: function (r, S) { return S.name('materials', r.materialId) + ' / ' + S.name('warehouses', r.warehouseId); },
      fields: [
        { key: 'materialId', label: 'ماده', type: 'ref', ref: 'materials', required: true },
        { key: 'warehouseId', label: 'انبار', type: 'ref', ref: 'warehouses', required: true },
        { key: 'qty', label: 'موجودی', type: 'number', min: 0, required: true },
        { key: 'onOrder', label: 'در راه (سفارش باز)', type: 'number', min: 0, default: 0 },
        { key: 'asOf', label: 'تاریخ موجودی', type: 'date' }
      ]
    },

    /* ------------------------------ چرخه IBP ------------------------------ */
    cycleSteps: {
      naturalKey: ['cycle', 'order'],
      label: 'مراحل چرخه IBP', single: 'مرحله چرخه', group: 'process', icon: 'cycle',
      display: function (r) { return IBP.jalali.label(r.cycle) + ' / ' + r.name; },
      fields: [
        { key: 'cycle', label: 'چرخه', type: 'period', required: true },
        { key: 'order', label: 'ترتیب', type: 'number', min: 1, required: true, width: 70 },
        { key: 'name', label: 'مرحله', type: 'text', required: true },
        { key: 'owner', label: 'مسئول', type: 'text' },
        { key: 'dueDate', label: 'سررسید', type: 'date' },
        { key: 'status', label: 'وضعیت', type: 'select', options: ['انجام نشده', 'در حال انجام', 'تکمیل', 'تأخیر'], default: 'انجام نشده' },
        { key: 'notes', label: 'یادداشت', type: 'textarea' }
      ]
    }
  };

  ENTITIES.events = {
    label: 'مناسبت‌ها و رویدادها', single: 'مناسبت', group: 'demand', icon: 'flag',
    fields: [
      { key: 'code', label: 'کد', type: 'text', required: true, unique: true, width: 90 },
      { key: 'name', label: 'نام مناسبت', type: 'text', required: true },
      { key: 'kind', label: 'نوع', type: 'select', options: ['رمضان', 'محرم', 'کمپین', 'سایر'], required: true, hint: 'رمضان و محرم از تقویم قمری خودکار محاسبه می‌شوند' },
      { key: 'startPeriod', label: 'از ماه', type: 'period', hint: 'برای کمپین و سایر' },
      { key: 'endPeriod', label: 'تا ماه', type: 'period' },
      { key: 'notes', label: 'توضیحات', type: 'textarea' }
    ]
  };
  ENTITIES.eventImpacts = {
    label: 'اثر مناسبت‌ها', single: 'اثر مناسبت', group: 'demand', icon: 'trend',
    naturalKey: ['eventId', 'familyId'],
    display: function (r, S) { return S.name('events', r.eventId) + ' ← ' + S.name('families', r.familyId); },
    fields: [
      { key: 'eventId', label: 'مناسبت', type: 'ref', ref: 'events', required: true },
      { key: 'familyId', label: 'خانواده محصول', type: 'ref', ref: 'families', required: true },
      { key: 'uplift', label: 'اثر بر تقاضا', type: 'percent', min: -1, max: 10, required: true, hint: 'برای یک ماه کامل مناسبت؛ منفی یعنی کاهش' },
      { key: 'source', label: 'منبع', type: 'select', options: ['کارشناسی', 'برآورد آماری'], default: 'کارشناسی' }
    ]
  };
  ENTITIES.demandAdjustments = {
    label: 'سوابق تغییر پیش‌بینی', single: 'تغییر پیش‌بینی', group: 'demand', icon: 'edit', heavy: true,
    display: function (r) { return r.target + ' / ' + IBP.jalali.label(r.period); },
    fields: [
      { key: 'cycle', label: 'چرخه', type: 'period', required: true },
      { key: 'period', label: 'ماه', type: 'period', required: true },
      { key: 'level', label: 'سطح', type: 'select', options: ['محصول', 'خانواده', 'شرکت'], required: true },
      { key: 'target', label: 'مورد', type: 'text', required: true },
      { key: 'oldQty', label: 'مقدار قبلی', type: 'number' },
      { key: 'newQty', label: 'مقدار جدید', type: 'number' },
      { key: 'reason', label: 'دلیل', type: 'select', options: ['کمپین و تبلیغات', 'مناسبت', 'قرارداد یا سفارش جدید', 'تقاضای درون‌گروهی', 'محدودیت بازار', 'اصلاح داده', 'ورود از Excel', 'سایر'], default: 'سایر' },
      { key: 'note', label: 'توضیح', type: 'textarea' },
      { key: 'at', label: 'زمان ثبت', type: 'text' }
    ]
  };

  ENTITIES.actions = {
    label: 'تصمیم‌ها و اقدامات', single: 'تصمیم یا اقدام', group: 'process', icon: 'check',
    naturalKey: ['cycle', 'title'],
    display: function (r) { return r.title; },
    fields: [
      { key: 'cycle', label: 'چرخه (جلسه)', type: 'period', required: true },
      { key: 'kind', label: 'نوع', type: 'select', options: ['تصمیم', 'اقدام', 'ریسک'], default: 'اقدام', required: true },
      { key: 'title', label: 'عنوان', type: 'text', required: true },
      { key: 'area', label: 'حوزه', type: 'select', options: ['تقاضا', 'تأمین', 'مالی', 'پورتفوی', 'عمومی'], default: 'عمومی' },
      { key: 'owner', label: 'مسئول', type: 'text' },
      { key: 'dueDate', label: 'سررسید', type: 'date' },
      { key: 'priority', label: 'اولویت', type: 'select', options: ['بالا', 'متوسط', 'کم'], default: 'متوسط' },
      { key: 'status', label: 'وضعیت', type: 'select', options: ['باز', 'در حال انجام', 'انجام شد', 'لغو'], default: 'باز' },
      { key: 'note', label: 'شرح و نتیجه', type: 'textarea' }
    ]
  };

  /* ------------------------------ چرخه ساده IBP (نسخه ۱) ------------------------------ */
  var MONTHLY = ['ماهانه', 'فصلی (هر ۳ ماه)', 'شش‌ماهه', 'یک‌باره'];
  ENTITIES.promotions = {
    label: 'پروموشن‌ها و طرح‌های فروش', single: 'پروموشن یا طرح فروش', group: 'demand', icon: 'sparkles',
    naturalKey: ['name', 'startPeriod'],
    display: function (r) { return r.name; },
    fields: [
      { key: 'name', label: 'عنوان', type: 'text', required: true },
      { key: 'kind', label: 'نوع', type: 'select', options: ['پروموشن', 'طرح فروش', 'قرارداد ویژه', 'تخفیف قیمتی', 'ورود به بازار جدید', 'سایر'], default: 'پروموشن' },
      { key: 'familyId', label: 'خانواده', type: 'ref', ref: 'families', hint: 'خالی = همه خانواده‌ها' },
      { key: 'productId', label: 'محصول', type: 'ref', ref: 'products', hint: 'اگر برای یک محصول خاص است' },
      { key: 'startPeriod', label: 'از ماه', type: 'period', required: true },
      { key: 'endPeriod', label: 'تا ماه', type: 'period', required: true },
      { key: 'uplift', label: 'اثر بر تقاضا', type: 'percent', min: -1, max: 10, required: true, hint: 'مثلاً ۱۵٪ افزایش فروش در ماه‌های طرح' },
      { key: 'priceEffect', label: 'اثر بر قیمت فروش', type: 'percent', min: -1, max: 1, default: 0, hint: 'تخفیف طرح؛ منفی یعنی کاهش قیمت' },
      { key: 'active', label: 'فعال', type: 'bool', default: true },
      { key: 'note', label: 'توضیح', type: 'textarea' }
    ]
  };
  ENTITIES.demandInputs = {
    label: 'نظر ذینفعان بر تقاضا', single: 'نظر ذینفع', group: 'demand', icon: 'users',
    naturalKey: ['role', 'familyId', 'productId', 'startPeriod'],
    display: function (r, S) { return r.role + ' / ' + (r.productId ? S.name('products', r.productId) : r.familyId ? S.name('families', r.familyId) : 'کل شرکت'); },
    fields: [
      { key: 'role', label: 'ذینفع', type: 'select', options: ['مدیر فروش', 'مدیر بازاریابی', 'مدیر بازرگانی', 'مدیر کارخانه', 'مدیر مالی', 'مدیرعامل', 'هیئت‌مدیره'], required: true },
      { key: 'familyId', label: 'خانواده', type: 'ref', ref: 'families', hint: 'خالی = همه' },
      { key: 'productId', label: 'محصول', type: 'ref', ref: 'products' },
      { key: 'startPeriod', label: 'از ماه', type: 'period', required: true },
      { key: 'endPeriod', label: 'تا ماه', type: 'period', required: true },
      { key: 'method', label: 'نوع نظر', type: 'select', options: ['درصد تغییر', 'مقدار ماهانه (جایگزین)'], default: 'درصد تغییر', required: true },
      { key: 'value', label: 'مقدار', type: 'number', required: true, digits: 3, hint: 'درصد را به‌صورت عدد اعشاری (۰٫۰۵ = ۵٪) یا مقدار ماهانه به واحد محصول' },
      { key: 'reason', label: 'دلیل', type: 'text' },
      { key: 'active', label: 'اعمال شود', type: 'bool', default: true }
    ]
  };
  ENTITIES.materialPurchases = {
    label: 'برنامه خرید و ورود مواد', single: 'ردیف برنامه خرید', group: 'supply', icon: 'truck', heavy: true,
    naturalKey: ['materialId', 'period', 'poNumber'],
    display: function (r, S) { return S.name('materials', r.materialId) + ' / ' + IBP.jalali.label(r.period) + (r.poNumber ? ' / ' + r.poNumber : ''); },
    fields: [
      { key: 'materialId', label: 'ماده', type: 'ref', ref: 'materials', required: true },
      { key: 'period', label: 'ماه ورود به انبار', type: 'period', required: true },
      { key: 'poNumber', label: 'شماره سفارش خرید', type: 'text', hint: 'برای سفارش‌های باز؛ سفارش در راه فقط از این ردیف‌ها خوانده می‌شود' },
      { key: 'qty', label: 'مقدار', type: 'number', min: 0, required: true },
      { key: 'unitPrice', label: 'قیمت خرید واحد', type: 'money', min: 0, hint: 'خالی = قیمت ماده در داده پایه' },
      { key: 'status', label: 'وضعیت', type: 'select', options: ['برنامه‌ای', 'سفارش‌شده', 'قطعی'], default: 'برنامه‌ای' }
    ]
  };
  ENTITIES.cashItems = {
    label: 'منابع و مصارف نقدی', single: 'قلم منابع یا مصارف', group: 'finance', icon: 'coins',
    naturalKey: ['name'],
    display: function (r) { return r.name; },
    fields: [
      { key: 'name', label: 'عنوان', type: 'text', required: true },
      { key: 'direction', label: 'نوع', type: 'select', options: ['منابع', 'مصارف'], required: true },
      { key: 'category', label: 'گروه', type: 'select', options: ['حقوق و دستمزد', 'سربار تولید', 'انرژی و آب', 'هزینه‌های اداری و فروش', 'حمل و توزیع', 'مالیات و عوارض', 'سرمایه‌ای', 'سهامداران', 'سایر منابع', 'سایر مصارف'], default: 'سایر مصارف' },
      { key: 'amount', label: 'مبلغ هر نوبت', type: 'money', min: 0, required: true },
      { key: 'frequency', label: 'تکرار', type: 'select', options: MONTHLY, default: 'ماهانه' },
      { key: 'growth', label: 'رشد ماهانه', type: 'percent', min: -1, max: 1, default: 0 },
      { key: 'startPeriod', label: 'از ماه', type: 'period', hint: 'خالی = از ماه اول برنامه' },
      { key: 'endPeriod', label: 'تا ماه', type: 'period', hint: 'خالی = تا پایان افق' },
      { key: 'note', label: 'توضیح', type: 'textarea' }
    ]
  };
  ENTITIES.loans = {
    label: 'تسهیلات و وام‌ها', single: 'تسهیلات', group: 'finance', icon: 'stack',
    naturalKey: ['name'],
    display: function (r) { return r.name; },
    fields: [
      { key: 'name', label: 'عنوان (بانک / نوع)', type: 'text', required: true },
      { key: 'principal', label: 'مبلغ اصل', type: 'money', min: 0, required: true },
      { key: 'drawPeriod', label: 'ماه دریافت', type: 'period', required: true, hint: 'برای وام‌های قبلی، ماه دریافت گذشته را بزنید تا فقط اقساط باقی‌مانده محاسبه شود' },
      { key: 'annualRate', label: 'نرخ سود سالانه', type: 'percent', min: 0, max: 1, default: 0.23 },
      { key: 'termMonths', label: 'مدت بازپرداخت (ماه)', type: 'number', min: 1, default: 12 },
      { key: 'graceMonths', label: 'دوره تنفس (ماه)', type: 'number', min: 0, default: 0, hint: 'در دوره تنفس فقط سود پرداخت می‌شود' },
      { key: 'method', label: 'روش بازپرداخت', type: 'select', options: ['اقساط مساوی', 'اصل مساوی', 'یکجا در سررسید'], default: 'اقساط مساوی' },
      { key: 'note', label: 'توضیح', type: 'textarea' }
    ]
  };

  ENTITIES.processYields = {
    label: 'جدول بازدهی فرایند (هم‌محصولی)', single: 'ردیف بازدهی', group: 'supply', icon: 'flask',
    naturalKey: ['process', 'recipe', 'kind', 'outputFamilyId', 'outputProductId', 'validFrom'],
    display: function (r, S) { return r.process + ' / ' + (r.outputProductId ? S.name('products', r.outputProductId) : r.outputFamilyId ? S.name('families', r.outputFamilyId) : r.kind); },
    fields: [
      { key: 'process', label: 'فرایند', type: 'text', required: true, hint: 'مثلاً آسیاب گندم نان' },
      { key: 'recipe', label: 'دستور / گرید', type: 'text', hint: 'اختیاری؛ برای چند بازدهی مختلف در یک فرایند' },
      { key: 'inputMaterialId', label: 'ماده ورودی', type: 'ref', ref: 'materials', required: true },
      { key: 'kind', label: 'نوع خروجی', type: 'select', options: ['اصلی', 'جانبی', 'افت'], required: true, default: 'اصلی' },
      { key: 'outputFamilyId', label: 'خانواده خروجی اصلی', type: 'ref', ref: 'families', hint: 'همه کالاهای این خانواده خروجی اصلی این فرایندند' },
      { key: 'outputProductId', label: 'کالای خروجی', type: 'ref', ref: 'products' },
      { key: 'share', label: 'سهم از ورودی', type: 'percent', min: 0, max: 1, required: true, hint: 'جمع سهم خروجی اصلی، جانبی و افت هر فرایند باید ۱۰۰٪ باشد' },
      { key: 'resourceId', label: 'آسیاب / خط فرایند', type: 'ref', ref: 'resources' },
      { key: 'validFrom', label: 'معتبر از ماه', type: 'period' },
      { key: 'validTo', label: 'معتبر تا ماه', type: 'period' }
    ]
  };
  ENTITIES.calendar = {
    label: 'تقویم کاری ماهانه', single: 'روز کاری ماه', group: 'org', icon: 'calendar',
    naturalKey: ['plantId', 'period'],
    display: function (r, S) { return S.name('plants', r.plantId) + ' / ' + IBP.jalali.label(r.period); },
    fields: [
      { key: 'plantId', label: 'کارخانه', type: 'ref', ref: 'plants', required: true },
      { key: 'period', label: 'ماه', type: 'period', required: true },
      { key: 'workingDays', label: 'روز کاری', type: 'number', min: 0, max: 31, required: true, hint: 'تعطیلات نوروز، تعمیرات سالانه و …' }
    ]
  };
  ENTITIES.openingBalances = {
    label: 'مانده‌های ابتدای دوره', single: 'مانده ابتدای دوره', group: 'finance', icon: 'coins',
    naturalKey: ['item'],
    display: function (r) { return r.item; },
    fields: [
      { key: 'item', label: 'قلم', type: 'select', options: ['موجودی نقد', 'مطالبات از مشتریان', 'بدهی به تأمین‌کنندگان', 'حداقل نقد مجاز'], required: true },
      { key: 'amount', label: 'مبلغ', type: 'money', min: 0, required: true },
      { key: 'asOf', label: 'تاریخ', type: 'date' }
    ]
  };

  var GROUPS = [
    { id: 'org', label: 'ساختار سازمان' },
    { id: 'product', label: 'محصول' },
    { id: 'supply', label: 'تأمین' },
    { id: 'market', label: 'بازار و مشتری' },
    { id: 'txn', label: 'داده‌های عملیاتی' },
    { id: 'demand', label: 'برنامه‌ریزی تقاضا' },
    { id: 'finance', label: 'مالی و نقدینگی' },
    { id: 'process', label: 'فرایند' }
  ];

  Object.keys(ENTITIES).forEach(function (k) {
    var e = ENTITIES[k];
    e.key = k;
    // کلید طبیعی برای تشخیص رکورد تکراری هنگام ورود داده (پیش‌فرض: کد)
    if (!e.naturalKey && e.fields.some(function (f) { return f.key === 'code'; })) e.naturalKey = ['code'];
  });

  IBP.schema = {
    ENTITIES: ENTITIES,
    GROUPS: GROUPS,
    UOMS: UOMS,
    entity: function (k) { return ENTITIES[k]; },
    keys: function () { return Object.keys(ENTITIES); },
    field: function (k, f) { return (ENTITIES[k].fields || []).filter(function (x) { return x.key === f; })[0]; },
    /** موجودیت‌ها و فیلدهایی که به موجودیت داده‌شده ارجاع دارند */
    referrers: function (target) {
      var out = [];
      Object.keys(ENTITIES).forEach(function (k) {
        ENTITIES[k].fields.forEach(function (f) {
          if (f.type === 'ref' && f.ref === target) out.push({ entity: k, field: f.key });
        });
      });
      return out;
    },
    /** ترتیب موجودیت‌ها بر اساس وابستگی (ابتدا موجودیت‌هایی که دیگران به آن‌ها ارجاع می‌دهند) */
    order: function () {
      var done = [], seen = {};
      function visit(k) {
        if (seen[k]) return;
        seen[k] = true;
        ENTITIES[k].fields.forEach(function (f) { if (f.type === 'ref' && f.ref !== k) visit(f.ref); });
        done.push(k);
      }
      Object.keys(ENTITIES).forEach(visit);
      return done;
    },
    defaults: function (k) {
      var o = {};
      ENTITIES[k].fields.forEach(function (f) { if (f.default !== undefined) o[f.key] = f.default; });
      return o;
    }
  };
})(window.IBP = window.IBP || {});
