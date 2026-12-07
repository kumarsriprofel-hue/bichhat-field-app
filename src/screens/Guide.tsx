import { useT } from '../i18n';

const EN = [
  ['Before you start', 'Settings: set the Device ID (P1, P2 …, different on every phone), the team list and your name. Turn Demo mode OFF for real work.'],
  ['Every morning', 'Home → “Start today’s session”. Fill weather, river state, equipment and the benchmark. Every record is linked to this session.'],
  ['New record', 'Home → “New record” → pick a form. Everything is saved automatically as a draft while you type. Tap “Save record” when done.'],
  ['GPS', 'Wait until the accuracy is green (≤ 10 m), then “Use this fix”. For benchmarks, cross-sections and breach points use “Average 30 s”. If the accuracy stays red, type a reason.'],
  ['Photos', 'Tap “Take photo”. Choose the view (river side, land side, along crest …) and add a caption. Hold the phone steady towards the subject so the compass bearing is right.'],
  ['Levelling', 'Cross-section form → Auto level. Row 1 = backsight on the benchmark. Enter IS for each point and the offset (tape). Change point: FS and BS on one row. The check must show ✔.'],
  ['Flood boundary', 'Form “Flood extent boundary” → Track → Start track. Walk the boundary with the app open. Stop, then “Close polygon” if it is a closed area.'],
  ['Interviews', 'Read the consent statement in Bangla. If the answer is No, save and stop. Never write names or phone numbers in the form — use the private contact list in Settings.'],
  ['Mistakes', 'Open the record, correct it and “Save changes” — the old value is kept in the edit history. Wrong record? “Void record” with a reason. Nothing is deleted.'],
  ['Every evening', 'Settings → “Back up now”. Copy the .zip from Downloads to the laptop. The laptop imports all phones with “Import / merge backups”.'],
];
const BN = [
  ['শুরু করার আগে', 'সেটিংস: ডিভাইস আইডি (P1, P2 …, প্রতিটি ফোনে আলাদা), দলের তালিকা ও আপনার নাম দিন। আসল কাজের জন্য ডেমো মোড বন্ধ রাখুন।'],
  ['প্রতিদিন সকালে', 'হোম → “আজকের সেশন শুরু করুন”। আবহাওয়া, নদীর অবস্থা, যন্ত্রপাতি ও বেঞ্চমার্ক লিখুন। প্রতিটি রেকর্ড এই সেশনের সাথে যুক্ত হয়।'],
  ['নতুন রেকর্ড', 'হোম → “নতুন রেকর্ড” → ফর্ম বাছুন। লেখার সময় সবকিছু খসড়া হিসেবে স্বয়ংক্রিয়ভাবে সংরক্ষিত হয়। শেষে “রেকর্ড সংরক্ষণ” চাপুন।'],
  ['জিপিএস', 'নির্ভুলতা সবুজ (≤ ১০ মি) হওয়া পর্যন্ত অপেক্ষা করুন, তারপর “এই অবস্থান ব্যবহার”। বেঞ্চমার্ক, প্রস্থচ্ছেদ ও ভাঙনের বিন্দুর জন্য “৩০ সেকেন্ড গড়” ব্যবহার করুন। লাল থাকলে কারণ লিখুন।'],
  ['ছবি', '“ছবি তুলুন” চাপুন। দৃশ্য (নদীর দিক, ভূমির দিক, ক্রেস্ট বরাবর …) বাছুন ও ক্যাপশন দিন। কম্পাস দিক ঠিক রাখতে ফোন বিষয়ের দিকে স্থির রাখুন।'],
  ['লেভেলিং', 'প্রস্থচ্ছেদ ফর্ম → অটো লেভেল। প্রথম সারি = বেঞ্চমার্কে ব্যাকসাইট। প্রতিটি বিন্দুর IS ও অফসেট (ফিতা) লিখুন। চেঞ্জ পয়েন্ট: একই সারিতে FS ও BS। যাচাইয়ে ✔ আসতে হবে।'],
  ['বন্যার সীমানা', '“বন্যার সীমানা” ফর্ম → ট্র্যাক → ট্র্যাক শুরু। অ্যাপ খোলা রেখে সীমানা ধরে হাঁটুন। থামিয়ে, বন্ধ এলাকা হলে “বহুভুজ বন্ধ করুন”।'],
  ['সাক্ষাৎকার', 'সম্মতির বিবৃতি বাংলায় পড়ে শোনান। উত্তর “না” হলে সংরক্ষণ করে থামুন। ফর্মে কখনো নাম বা ফোন নম্বর লিখবেন না — সেটিংসের ব্যক্তিগত যোগাযোগ তালিকা ব্যবহার করুন।'],
  ['ভুল হলে', 'রেকর্ড খুলে সংশোধন করুন ও “পরিবর্তন সংরক্ষণ” চাপুন — পুরনো মান ইতিহাসে থাকে। ভুল রেকর্ড? কারণসহ “রেকর্ড বাতিল”। কিছুই মুছে ফেলা হয় না।'],
  ['প্রতিদিন সন্ধ্যায়', 'সেটিংস → “এখনই ব্যাকআপ”। ডাউনলোডস থেকে .zip ফাইল ল্যাপটপে কপি করুন। ল্যাপটপে “Import / merge backups” দিয়ে সব ফোনের তথ্য একত্র করুন।'],
];

export function Guide() {
  const { lang, t } = useT();
  const rows = lang === 'bn' ? BN : EN;
  return (
    <div className="page">
      <button className="btn ghost" onClick={() => history.back()}>
        ← {t('back')}
      </button>
      <div className="card guide">
        <div className="card-title">{lang === 'bn' ? 'ব্যবহার নির্দেশিকা' : 'User guide'}</div>
        <ol>
          {rows.map(([h, b]) => (
            <li key={h}>
              <b>{h}.</b> {b}
            </li>
          ))}
        </ol>
        <p className="hint">{t('install_hint')}</p>
      </div>
    </div>
  );
}
