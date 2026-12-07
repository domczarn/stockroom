// Admin console: overview, money, members (with a full profile sheet per person), Pip & costs, ops, broadcast email,
// invites, activity and app settings.
let adminTab = 'overview', adminData = {overview: null, people: null, activity: null, settings: null, dash: null}, adminError = '', adminDays = 30;
let adminQuery = '', adminFilter = 'all', adminSort = 'newest', adminActivityQuery = '', adminMember = null, adminInviteResults = null;

const ACTION_LABELS = {
  member_joined: 'Joined', member_invited: 'Invited', member_approved: 'Approved', member_suspended: 'Suspended', member_reactivated: 'Reactivated',
  admin_view: 'Viewed workspace (admin)', admin_export: 'Exported data (admin)', admin_signed_out_everywhere: 'Signed out everywhere (admin)',
  admin_removed_pro: 'Pro removed (admin)', admin_reset_allowance: 'Monthly allowance reset (admin)', admin_renamed_member: 'Renamed (admin)',
  admin_deleted_member: 'Account deleted (admin)', admin_cleared_password: 'Password removed (admin)', admin_cleared_passkeys: 'Passkeys removed (admin)', admin_promo_stripe: 'Promo code created in Stripe', admin_granted_pro_forever: 'Pro granted forever (admin)', workspace_save: 'Saved workspace',
};
const actionLabel = a => ACTION_LABELS[a] || (/^admin_gifted_pro_(\d+)d$/.test(a) ? 'Gifted ' + a.match(/(\d+)d$/)[1] + ' days of Pro (admin)' : /^admin_broadcast_/.test(a) ? 'Broadcast email sent' : 0) || (/^admin_granted_pro_(\d+)m$/.test(a) ? 'Pro granted for ' + a.match(/(\d+)m$/)[1] + ' months (admin)' : /^admin_settings_/.test(a) ? 'App settings changed' : a.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()));
const ago = iso => {
  if (!iso) return 'Never';
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'Just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago';
  return new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
};
const dateGB = iso => iso ? new Date(iso).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : '—';
const initial = m => esc(((m.username || m.name || m.email || '?')[0] || '?').toUpperCase());
function planBadge(m) {
  if (m.status === 'suspended') return '<span class="adm-badge bad">Suspended</span>';
  if (m.trialUntil) return '<span class="adm-badge pro">Trial · ' + Math.max(0, Math.ceil((Date.parse(m.trialUntil) - Date.now()) / 864e5)) + 'd</span>';
  if (m.plan === 'pro') return '<span class="adm-badge pro">' + (m.comped ? 'Pro · comped' : 'Pro') + '</span>';
  return '<span class="adm-badge">Free</span>';
}

async function loadAdmin() {
  adminError = '';
  try {
    const [overview, people, activity, settings, dash] = await Promise.all([
      api('/api/admin/overview'), api('/api/admin/people'), api('/api/admin/activity?limit=300'), api('/api/admin/settings'), api('/api/admin/dashboard?days=' + adminDays).catch(() => null)]);
    adminData = {overview, people, activity, settings: settings.settings, dash};
    members = people.members.map(m => ({email: m.email, user_id: m.userId, name: m.name, status: m.status})); // workspace picker
    adminEvents = activity.events;
  } catch (error) { adminError = error.message; }
}

function adminView() {
  const tabs = [['overview', 'Overview'], ['money', 'Money'], ['members', 'Members'], ['pip', 'Pip & costs'], ['ops', 'Ops'], ['broadcast', 'Broadcast'], ['invite', 'Invite'], ['activity', 'Activity'], ['settings', 'Settings']];
  const head = '<div class="view-tabs adm-tabs" role="tablist" aria-label="Admin sections">' + tabs.map(([k, l]) =>
    '<button type="button" role="tab" data-adm-tab="' + k + '" aria-selected="' + (k === adminTab) + '">' + l +
    (k === 'members' && adminData.people ? ' <span class="view-count">' + adminData.people.members.length + '</span>' : '') + '</button>').join('') + '</div>';
  if (adminError) return head + '<section class="panel"><p>' + esc(adminError) + '</p><button class="secondary" data-adm-reload>Try again</button></section>';
  if (!adminData.overview) return head + '<section class="panel">' + srWait(['Loading members…', 'Adding up the numbers…', 'Nearly there…']) + '</section>';
  const body = {overview: admOverview, money: admMoney, members: admMembers, pip: admPip, ops: admOps, broadcast: admBroadcast, invite: admInvite, activity: admActivity, settings: admSettings}[adminTab]();
  return head + '<div class="adm-body">' + body + '</div>';
}

function admOverview() {
  const o = adminData.overview;
  const tile = (label, value, note) => '<div class="metric"><span>' + label + '</span><strong>' + value + '</strong><small>' + note + '</small></div>';
  const max = Math.max(1, ...o.signups.map(d => d.count));
  const bars = o.signups.map((d, i) => '<rect x="' + (i * 10 + 1) + '" y="' + (60 - Math.round(d.count / max * 56)) + '" width="8" height="' + Math.max(1, Math.round(d.count / max * 56)) + '" rx="2"' + (d.count ? '' : ' class="zero"') + '><title>' + esc(dateGB(d.date)) + ': ' + d.count + '</title></rect>').join('');
  const people = adminData.people.members;
  const limit = Number(adminData.settings.free_limit);
  const list = (title, rows, why) => rows.length ? '<div class="adm-attn"><h3>' + title + ' <span class="view-count">' + rows.length + '</span></h3>' + rows.slice(0, 5).map(m =>
    '<button type="button" class="adm-row compact" data-adm-open="' + esc(m.userId || '') + '"' + (m.userId ? '' : ' disabled') + '><span class="adm-avatar">' + initial(m) + '</span><span class="adm-who"><b>' + esc(m.name) + '</b><small>' + esc(m.email) + '</small></span><small class="adm-why">' + esc(why(m)) + '</small></button>').join('') + '</div>' : '';
  return '<div class="metrics adm-kpis">' +
    tile('Members', o.members, o.new30 + ' joined in 30 days') + tile('Active this week', o.active7, o.active30 + ' in the last 30 days') +
    tile('Pro', o.pro, o.paid + ' paying · ' + o.comped + ' comped') + tile('Monthly revenue', '£' + o.mrr, 'From paid Pro plans') +
    tile('Stock tracked', o.items.toLocaleString('en-GB'), 'Items across all members') + tile('Sales recorded', gbp(o.revenue), 'By all members') +
    '</div>' +
    '<section class="panel"><div class="adm-panel-head"><h2>Sign-ups</h2><span class="footnote">Last 30 days · ' + o.new30 + ' total</span></div><svg class="adm-bars" viewBox="0 0 300 62" preserveAspectRatio="none" role="img" aria-label="Sign-ups per day">' + bars + '</svg></section>' +
    '<section class="panel"><h2>Needs attention</h2>' +
    (list('At the free limit', people.filter(m => m.plan === 'free' && m.status === 'active' && m.addedThisMonth >= limit), m => m.addedThisMonth + ' of ' + limit + ' items') +
     list('Signed up but never added stock', people.filter(m => !m.items && m.userId), m => 'Joined ' + ago(m.joined)) +
     list('Added stock, emails not set up', people.filter(m => m.items && m.userId && !m.emails && !m.gmail), m => m.items + ' items') +
     list('Invited, not joined yet', people.filter(m => !m.userId), () => 'Waiting') +
     list('Suspended', people.filter(m => m.status === 'suspended'), () => 'No access') ||
     '<p class="footnote">Nothing needs you right now.</p>') + '</section>' +
    (o.funnel?.length ? '<section class="panel"><div class="adm-panel-head"><h2>How far new sellers get</h2><span class="footnote">Everyone who signed up · the biggest drop is where to fix setup</span></div><div class="adm-usage adm-funnel">' +
      o.funnel.map((f, i) => { const pct = f.of ? Math.round(f.n / f.of * 100) : 0; const prev = i ? o.funnel[i - 1] : null; const drop = prev && prev.n && i < 4 ? Math.round((1 - f.n / prev.n) * 100) : null; return '<div><span>' + esc(f.label) + '</span><i><b class="w' + Math.max(1, Math.round(pct / 10)) + '"></b></i><em>' + f.n + '</em>' + (drop ? '<small class="adm-drop">−' + drop + '%</small>' : '<small></small>') + '</div>'; }).join('') + '</div></section>' : '') +
    '<section class="panel"><div class="adm-panel-head"><h2>What people use</h2><span class="footnote">Last 7 days · screen opens, not people</span></div>' +
      (o.usage?.length ? '<div class="adm-usage">' + o.usage.map(u => { const max = o.usage[0].n || 1; return '<div><span>' + esc(String(u.feature).replace(/^tab:/, '').replace(/^use:/, '⚡ ')) + '</span><i><b class="w' + Math.max(1, Math.round(u.n / max * 10)) + '"></b></i><em>' + u.n + '</em></div>'; }).join('') + '</div>' : '<p class="footnote">Nothing yet.</p>') + '</section>' +
    '<section class="panel"><div class="adm-panel-head"><h2>Errors</h2><span class="footnote">Last 24 hours · server and phones</span></div>' +
      (o.errors?.count ? '<p><b class="err-count">' + o.errors.count + '</b> error' + (o.errors.count === 1 ? '' : 's') + '. You get an email if 10+ happen within an hour.</p><details class="adm-errors"><summary>Show latest</summary>' + o.errors.recent.slice(0, 15).map(e => '<div class="mini-stat"><span>' + esc(e.status + ' ' + e.path) + '<small>' + esc(e.message) + '</small></span><b>' + esc(ago(e.at)) + '</b></div>').join('') + '</details>'
        : '<p class="ai-status ok"><b>✓ No errors</b></p>') + '</section>' +
    '<section class="panel adm-status"><h2>App status</h2>' +
    '<div class="mini-stat"><span>Sign-ups</span><b>' + (adminData.settings.signups_open === '1' ? 'Open to anyone' : 'Invite-only') + '</b></div>' +
    '<div class="mini-stat"><span>Free plan</span><b>' + esc(adminData.settings.free_limit) + ' new items a month</b></div>' +
    '<div class="mini-stat"><span>Announcement</span><b>' + (adminData.settings.announcement_on === '1' && adminData.settings.announcement ? 'Showing' : 'Off') + '</b></div>' +
    '<button type="button" class="secondary" data-adm-tab="settings">Change app settings</button></section>';
}

function admFiltered() {
  const q = adminQuery.trim().toLowerCase(), limit = Number(adminData.settings.free_limit), day = 86400000;
  let rows = adminData.people.members.filter(m => !q || [m.name, m.email, m.username].some(v => (v || '').toLowerCase().includes(q)));
  const f = {
    pro: m => m.plan === 'pro', free: m => m.plan === 'free', comped: m => m.comped, suspended: m => m.status === 'suspended',
    inactive: m => !m.lastActive || Date.now() - Date.parse(m.lastActive) > 30 * day, limit: m => m.plan === 'free' && m.addedThisMonth >= limit, invited: m => !m.userId,
  }[adminFilter];
  if (f) rows = rows.filter(f);
  const by = {newest: (a, b) => (b.joined || '').localeCompare(a.joined || ''), active: (a, b) => (b.lastActive || '').localeCompare(a.lastActive || ''),
    items: (a, b) => b.items - a.items, revenue: (a, b) => b.revenue - a.revenue, name: (a, b) => (a.name || '').localeCompare(b.name || '')}[adminSort];
  return rows.sort(by);
}
function admMembers() {
  const filters = [['all', 'All'], ['pro', 'Pro'], ['free', 'Free'], ['comped', 'Comped'], ['limit', 'At limit'], ['inactive', 'Inactive 30d'], ['invited', 'Invited'], ['suspended', 'Suspended']];
  const rows = admFiltered();
  return '<div class="adm-toolbar"><input type="search" id="admSearch" placeholder="Search name, email or username" value="' + esc(adminQuery) + '" aria-label="Search members">' +
    '<select id="admSort" aria-label="Sort members">' + [['newest', 'Newest'], ['active', 'Last active'], ['items', 'Most stock'], ['revenue', 'Most sales'], ['name', 'Name A–Z']].map(([k, l]) => '<option value="' + k + '"' + (k === adminSort ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
    '<button type="button" class="secondary" data-adm-csv>Export CSV</button></div>' +
    '<div class="stock-filters adm-filters" role="group" aria-label="Filter members">' + filters.map(([k, l]) => '<button type="button" data-adm-filter="' + k + '" aria-pressed="' + (k === adminFilter) + '">' + l + '</button>').join('') + '</div>' +
    '<section class="panel adm-list">' + (rows.length ? rows.map(m =>
      '<button type="button" class="adm-row" data-adm-open="' + esc(m.userId || '') + '"' + (m.userId ? '' : ' disabled title="Hasn’t signed in yet"') + '>' +
      '<span class="adm-avatar">' + initial(m) + '</span><span class="adm-who"><b>' + esc(m.name) + (m.username ? ' <i>@' + esc(m.username) + '</i>' : '') + '</b><small>' + esc(m.email) + '</small></span>' +
      '<span class="adm-meta"><small>' + m.items + ' items · ' + gbp(m.revenue) + '</small><small>' + (m.userId ? 'Active ' + ago(m.lastActive) : 'Invited ' + ago(m.joined)) + '</small></span>' + planBadge(m) + '</button>').join('')
      : '<p class="footnote">No members match.</p>') + '</section>';
}

function admInvite() {
  const open = adminData.settings.signups_open === '1';
  return '<section class="panel"><h2>Invite people</h2><p>Add one or more emails. They can sign in straight away with a code' + (open ? '' : ', even while sign-ups are invite-only') + '.</p>' +
    '<label>Email addresses<textarea id="admInviteEmails" rows="4" placeholder="sam@example.com, alex@example.com"></textarea></label>' +
    '<label class="adm-check"><input type="checkbox" id="admInviteSend" checked> Email them an invite with a link</label>' +
    '<button type="button" class="action" data-adm-invite>Send invites</button>' +
    (adminInviteResults ? '<ul class="adm-results">' + adminInviteResults.map(r => '<li><b>' + esc(r.email) + '</b><small>' + (r.existed ? 'Already a member' : 'Added') + (r.sent ? ' · invite emailed' : document.getElementById('admInviteSend')?.checked === false ? '' : ' · email not sent') + '</small></li>').join('') + '</ul>' : '') +
    '</section><p class="footnote">Sign-ups are currently <b>' + (open ? 'open to anyone' : 'invite-only') + '</b>. Change this in App settings.</p>';
}

function admActivity() {
  const q = adminActivityQuery.trim().toLowerCase();
  const rows = adminData.activity.events.filter(e => e.action !== 'workspace_save').filter(e => !q || [actionLabel(e.action), e.target, e.actor].some(v => (v || '').toLowerCase().includes(q)));
  return '<div class="adm-toolbar"><input type="search" id="admActivitySearch" placeholder="Filter by person or action" value="' + esc(adminActivityQuery) + '" aria-label="Filter activity"></div>' +
    '<section class="panel adm-list">' + (rows.length ? rows.map(e => '<div class="adm-event"><span class="adm-dot ' + (/suspend|delete/.test(e.action) ? 'bad' : /pro|invite|joined|reactiv/.test(e.action) ? 'good' : '') + '"></span><span class="adm-who"><b>' + esc(actionLabel(e.action)) + '</b><small>' + esc(e.target || '') + (e.actor && e.actor !== e.target ? ' · by ' + esc(e.actor) : '') + '</small></span><time>' + esc(ago(e.at)) + '</time></div>').join('') : '<p class="footnote">No activity matches.</p>') + '</section>';
}

let adminAi = null;
async function admLoadAi() { adminAi = {checking: true}; if (tab === 'Admin') render(); try { adminAi = await api('/api/admin/ai-status'); } catch (error) { adminAi = {ok: false, reason: error.message}; } if (tab === 'Admin') render(); }
function admAiCard() {
  const a = adminAi;
  const body = !a ? '<p>Check whether Pip is using Claude or the free model.</p>' : a.checking ? '<p>Checking with Anthropic…</p>'
    : '<p class="ai-status ' + (a.ok ? 'ok' : 'bad') + '"><b>' + (a.ok ? '✓ Claude connected' : '✕ Not using Claude') + '</b>' + (a.model ? ' · ' + esc(a.model) : '') + '</p><p class="footnote">' + esc(a.reason) + '</p>';
  return '<section class="panel"><h2>Pip’s AI</h2>' + body + '<button type="button" class="secondary" data-adm-ai>' + (a ? 'Check again' : 'Check connection') + '</button></section>';
}
let adminBilling = null;
async function admSetupBilling() { adminBilling = {checking: true}; if (tab === 'Admin') render(); try { adminBilling = await api('/api/billing/setup', {method: 'POST', body: '{}'}); } catch (error) { adminBilling = {ok: false, reason: error.message}; } if (tab === 'Admin') render(); }
function admBillingCard() {
  const b = adminBilling;
  const body = !b ? '<p>Creates the Pro plan in Stripe (£7 a month, £60 a year) if it isn’t there yet, and checks your Stripe key works.</p>' : b.checking ? '<p>Talking to Stripe…</p>'
    : b.ok ? '<p class="ai-status ok"><b>✓ Stripe ready</b> · ' + (b.live ? 'live mode' : 'TEST mode') + '</p><p class="footnote">Product ' + esc(b.product) + '</p>'
    : '<p class="ai-status bad"><b>✕ Stripe not working</b></p><p class="footnote">' + esc(b.reason) + '</p>';
  return '<section class="panel"><h2>Billing</h2>' + body + '<button type="button" class="secondary" data-adm-billing>' + (b ? 'Check again' : 'Set up billing') + '</button></section>';
}
function admSettings() {
  const s = adminData.settings;
  return admAiCard() + admBillingCard() + '<section class="panel"><h2>Sign-ups</h2>' +
    '<label class="adm-switch"><input type="checkbox" id="admSignups"' + (s.signups_open === '1' ? ' checked' : '') + '><span></span><div><b>Anyone can sign up</b><small>Turn off for invite-only. Existing members can always sign in.</small></div></label></section>' +
    '<section class="panel"><h2>One-tap Gmail</h2><label class="adm-switch"><input type="checkbox" id="admGmailPublic"' + (s.gmail_public === '1' ? ' checked' : '') + '><span></span><div><b>Let members connect Gmail in one tap</b><small>Leave off until Google has verified Stockroom (paid yearly security check). Members forward their emails instead, which needs no Google approval. You can always connect.</small></div></label>' +
      '<label>Spaces when it’s on<input type="number" id="admGmailCap" min="0" max="100000" step="1" inputmode="numeric" value="' + esc(s.gmail_cap) + '"></label><p class="footnote">Unverified, Google allows 100 people in the app’s lifetime. People already connected keep working.</p></section>' +
    '<section class="panel"><h2>Company details</h2><p>Shown on the Privacy policy and Terms.</p><label>Company number<input id="admCompanyNumber" maxlength="12" value="' + esc(s.company_number) + '" placeholder="e.g. 12345678"></label><label>Registered office address<input id="admCompanyAddress" maxlength="200" value="' + esc(s.company_address) + '" placeholder="Street, town, postcode"></label></section>' +
    '<section class="panel"><h2>Free plan</h2><label>New items per month on Free<input type="number" id="admFreeLimit" min="0" max="10000" step="1" inputmode="numeric" value="' + esc(s.free_limit) + '"></label><label>Free Pro trial for new accounts (days, 0 = off)<input type="number" id="admTrialDays" min="0" max="90" step="1" inputmode="numeric" value="' + esc(s.trial_days ?? '21') + '"></label><p class="footnote">Pro is always unlimited. Changes apply immediately.</p></section>' +
    '<section class="panel"><h2>Announcement banner</h2><p>Shows at the top of the app for every member. Good for updates, new features or downtime.</p>' +
    '<label>Message<textarea id="admAnnouncement" rows="3" maxlength="280" placeholder="e.g. New: Pip can now write your Vinted listings.">' + esc(s.announcement) + '</textarea></label>' +
    '<label>Style<select id="admTone">' + [['info', 'Info (violet)'], ['success', 'Good news (green)'], ['warning', 'Warning (amber)']].map(([k, l]) => '<option value="' + k + '"' + (k === s.announcement_tone ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<label class="adm-switch"><input type="checkbox" id="admAnnounceOn"' + (s.announcement_on === '1' ? ' checked' : '') + '><span></span><div><b>Show the banner</b><small>Members can dismiss it. A new message shows again.</small></div></label>' +
    '</section>' +
    '<section class="panel"><h2>Pip</h2>' +
    '<label class="adm-switch"><input type="checkbox" id="admPipOff"' + (s.pip_off === '1' ? ' checked' : '') + '><span></span><div><b>Switch Pip off for everyone</b><small>Emergency stop if AI costs spike or answers go wrong. You still have it.</small></div></label>' +
    '<div class="adm-row3"><label>$ per million input tokens<input type="number" id="admAiIn" min="0" max="200" step="0.01" value="' + esc(s.ai_price_in) + '"></label><label>$ per million output tokens<input type="number" id="admAiOut" min="0" max="200" step="0.01" value="' + esc(s.ai_price_out) + '"></label></div>' +
    '<p class="footnote">Used for the cost estimates in Pip &amp; costs. Copy them from Anthropic’s pricing page for the model you use.</p></section>' +
    '<section class="panel"><h2>Promotion</h2><p>A sale for anyone not paying: a banner on Home and Plan &amp; billing, a strip on the landing page, and the discount at checkout. It switches off by itself at the end date.</p>' +
    '<label>Headline<input id="admPromoTitle" maxlength="80" value="' + esc(s.promo_title) + '" placeholder="e.g. Black Friday: 50% off Pro"></label>' +
    '<label>Details<input id="admPromoText" maxlength="200" value="' + esc(s.promo_text) + '" placeholder="e.g. Half price for your first 3 months."></label>' +
    '<div class="adm-row3"><label>Code<input id="admPromoCode" maxlength="30" value="' + esc(s.promo_code) + '" placeholder="BF50"></label>' +
    '<label>% off<input type="number" id="admPromoPercent" min="0" max="100" step="1" inputmode="numeric" value="' + esc(s.promo_percent) + '"></label>' +
    '<label>For months<input type="number" id="admPromoMonths" min="0" max="12" step="1" inputmode="numeric" value="' + esc(s.promo_months) + '" title="0 = first payment only"></label></div>' +
    '<label>Ends<input type="datetime-local" id="admPromoEnds" value="' + esc((s.promo_ends || '').slice(0, 16)) + '"></label>' +
    '<label class="adm-switch"><input type="checkbox" id="admPromoOn"' + (s.promo_on === '1' ? ' checked' : '') + '><span></span><div><b>Run the promotion</b><small>' + (s.promo_stripe ? 'Stripe code ready: applied at checkout by itself.' : 'Not in Stripe yet: people can still type the code at checkout once you create it.') + '</small></div></label>' +
    '<button type="button" class="secondary" data-adm-promo-stripe>' + (s.promo_stripe ? 'Recreate the code in Stripe' : 'Create the code in Stripe') + '</button>' +
    '</section><button type="button" class="action" data-adm-save-settings>Save app settings</button>';
}

// ---------- Member profile sheet ----------
function admSheet() {
  let dialog = document.getElementById('admMemberDialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'admMemberDialog';
    dialog.className = 'utility-dialog adm-dialog';
    document.body.append(dialog);
  }
  return dialog;
}
function admMemberHtml(d) {
  const m = d.member, limit = Number(adminData.settings?.free_limit || 20);
  const row = (label, value) => '<div class="mini-stat"><span>' + label + '</span><b>' + value + '</b></div>';
  const plan = m.plan === 'pro' ? (m.paid ? 'Pro · paying' : 'Pro · comped') + (m.planUntil ? ' until ' + dateGB(m.planUntil) : ' · forever') : 'Free · ' + m.addedThisMonth + ' of ' + limit + ' items this month';
  return '<div class="sheet-heading"><div class="adm-sheet-who"><span class="adm-avatar big">' + initial(m) + '</span><div><h2>' + esc(m.name) + '</h2><small>' + esc(m.email) + (m.username ? ' · @' + esc(m.username) : '') + '</small><div>' + planBadge(m) + '</div></div></div><button type="button" class="close-panel" data-close-dialog="admMemberDialog" aria-label="Close">×</button></div>' +
    '<div class="metrics adm-mini"><div class="metric"><span>Stock</span><strong>' + m.items + '</strong><small>' + m.sold + ' sold</small></div><div class="metric"><span>Sales</span><strong>' + gbp(m.revenue) + '</strong><small>Recorded</small></div><div class="metric"><span>Last active</span><strong>' + esc(ago(m.lastActive)) + '</strong><small>Joined ' + esc(dateGB(m.joined)) + '</small></div></div>' +
    '<section class="adm-sec"><h3>Plan</h3>' + row('Current plan', esc(plan)) +
      (d.stripeUrl ? '<a class="link" href="' + esc(d.stripeUrl) + '" target="_blank" rel="noopener">Open in Stripe ↗</a>' : '') +
      (m.paid ? '' : '<div class="adm-inline"><select id="admGrantMonths" aria-label="How long"><option value="1">1 month</option><option value="3">3 months</option><option value="6">6 months</option><option value="12" selected>12 months</option><option value="">Forever</option></select><button type="button" class="secondary" data-adm-act="grant_pro">Give Pro free</button>' +
      (m.comped ? '<button type="button" class="secondary" data-adm-act="remove_pro">Remove Pro</button>' : '') + '</div>') +
      (m.plan === 'free' ? '<button type="button" class="secondary" data-adm-act="reset_allowance">Reset this month’s allowance</button>' : '') +
      '<div class="adm-inline"><select id="admGiftDays" aria-label="Gift Pro for"><option value="7">7 days</option><option value="14">14 days</option><option value="30" selected>30 days</option><option value="90">90 days</option></select><button type="button" class="secondary" data-adm-act="gift_days">Gift Pro days</button></div>' + '</section>' +
    '<section class="adm-sec"><h3>Access</h3>' + row('Status', m.status === 'active' ? 'Active' : 'Suspended') + row('Signed in on', d.sessions.length + (d.sessions.length === 1 ? ' device' : ' devices')) + row('Passkeys', d.passkeys.length) + row('Gmail auto-updates', m.gmail ? 'Connected' : 'Not connected') +
      (d.sessions.length ? '<ul class="adm-devices">' + d.sessions.map(s => '<li><b>' + esc(admDevice(s.device)) + '</b><small>Signed in ' + esc(ago(new Date(s.created_at).toISOString())) + '</small></li>').join('') + '</ul>' : '') +
      '<div class="adm-inline"><button type="button" class="secondary" data-adm-view>View their workspace</button><button type="button" class="secondary" data-adm-export>Export their data</button>' +
      (d.sessions.length ? '<button type="button" class="secondary" data-adm-act="signout">Sign out everywhere</button>' : '') +
      '<button type="button" class="secondary" data-adm-act="clear_password">Remove their password</button>' +
      (d.passkeys.length ? '<button type="button" class="secondary" data-adm-act="clear_passkeys">Remove their passkeys</button>' : '') +
      '<button type="button" class="secondary ' + (m.status === 'active' ? 'stock-delete' : '') + '" data-adm-act="' + (m.status === 'active' ? 'suspend' : 'reactivate') + '">' + (m.status === 'active' ? 'Suspend access' : 'Reactivate') + '</button></div></section>' +
    '<section class="adm-sec"><h3>Details</h3><label>Display name<div class="adm-inline"><input id="admRename" value="' + esc(m.name) + '" maxlength="100"><button type="button" class="secondary" data-adm-act="rename">Save</button></div></label>' +
      '<label>Private note<textarea id="admNote" rows="3" maxlength="4000" placeholder="Only you can see this">' + esc(d.note) + '</textarea></label><button type="button" class="secondary" data-adm-act="note">Save note</button>' + (d.noteUpdated ? '<small class="footnote"> Updated ' + esc(ago(d.noteUpdated)) + '</small>' : '') + '</section>' +
    '<section class="adm-sec"><h3>History</h3>' + (d.events.filter(e => e.action !== 'workspace_save').slice(0, 12).map(e => row(esc(actionLabel(e.action)), esc(ago(e.created_at)))).join('') || '<p class="footnote">Nothing yet.</p>') + '</section>' +
    '<section class="adm-sec adm-danger"><h3>Delete account</h3><p>Removes their stock, sales, photos, sign-ins and profile for good. Type <b>' + esc(m.email) + '</b> to confirm.</p><div class="adm-inline"><input id="admDeleteConfirm" placeholder="' + esc(m.email) + '" autocomplete="off"><button type="button" class="secondary stock-delete" data-adm-act="delete">Delete forever</button></div></section>';
}
const admDevice = ua => !ua ? 'Unknown device' : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Browser';

async function admOpen(id) {
  const dialog = admSheet();
  dialog.innerHTML = srWait('Opening…', {small: true, ghost: false});
  if (!dialog.open) dialog.showModal();
  try { adminMember = await api('/api/admin/people/' + encodeURIComponent(id)); dialog.innerHTML = admMemberHtml(adminMember); }
  catch (error) { dialog.innerHTML = '<p>' + esc(error.message) + '</p><button class="secondary" data-close-dialog="admMemberDialog">Close</button>'; }
}

async function admAct(action, button) {
  const m = adminMember?.member; if (!m) return;
  const body = {action};
  if (action === 'suspend' && !confirm('Suspend ' + m.email + '? They’re signed out now and can’t get back in. Their data is kept.')) return;
  if (action === 'signout' && !confirm('Sign ' + m.email + ' out on every device?')) return;
  if (action === 'remove_pro' && !confirm('Move ' + m.email + ' back to Free?')) return;
  if (action === 'grant_pro') { const v = document.getElementById('admGrantMonths').value; body.months = v ? Number(v) : null; }
  if (action === 'gift_days') body.days = Number(document.getElementById('admGiftDays').value);
  if ((action === 'clear_password' || action === 'clear_passkeys') && !confirm('Remove ' + m.email + '’s ' + (action === 'clear_password' ? 'password' : 'passkeys') + '? They can still sign in with an email code.')) return;
  if (action === 'rename') body.name = document.getElementById('admRename').value;
  if (action === 'note') body.note = document.getElementById('admNote').value;
  if (action === 'delete') { body.confirm = document.getElementById('admDeleteConfirm').value; if (!confirm('Delete ' + m.email + ' and all their data forever? This can’t be undone.')) return; }
  button.disabled = true;
  try {
    const result = await api('/api/admin/people/' + encodeURIComponent(m.userId) + '/action', {method: 'POST', body: JSON.stringify(body)});
    toast({suspend: 'Access suspended.', reactivate: 'Access restored.', signout: 'Signed out everywhere.', grant_pro: 'Pro granted.', gift_days: 'Pro days gifted.', clear_password: 'Password removed.', clear_passkeys: 'Passkeys removed.', remove_pro: 'Moved to Free.', reset_allowance: 'Allowance reset.', rename: 'Name saved.', note: 'Note saved.', delete: 'Account deleted.'}[action] || 'Done.');
    await loadAdmin(); if (tab === 'Admin') render();
    if (result.deleted) { admSheet().close(); return; }
    await admOpen(m.userId);
  } catch (error) { toast(error.message); button.disabled = false; }
}

function admCsv() {
  exportCsv('Stockroom members - ' + todayUK(), [
    {label: 'Name', get: m => m.name}, {label: 'Email', get: m => m.email}, {label: 'Username', get: m => m.username}, {label: 'Status', get: m => m.status},
    {label: 'Plan', get: m => m.plan}, {label: 'Paying', get: m => m.paid ? 'Yes' : 'No'}, {label: 'Plan until', type: 'date', get: m => m.planUntil},
    {label: 'Joined', type: 'date', get: m => m.joined}, {label: 'Last active', type: 'date', get: m => m.lastActive},
    {label: 'Items', type: 'number', get: m => m.items}, {label: 'Sold', type: 'number', get: m => m.sold}, {label: 'Sales (GBP)', type: 'money', get: m => m.revenue},
    {label: 'Added this month', type: 'number', get: m => m.addedThisMonth},
  ], admFiltered());
}

document.addEventListener('click', async event => {
  const t = event.target;
  const tabBtn = t.closest('[data-adm-tab]');
  if (tabBtn) { adminTab = tabBtn.dataset.admTab; render(); return; }
  if (t.closest('[data-adm-reload]')) { await loadAdmin(); render(); return; }
  if (t.closest('[data-adm-ai]')) { await admLoadAi(); return; }
  if (t.closest('[data-adm-billing]')) { await admSetupBilling(); return; }
  const filter = t.closest('[data-adm-filter]');
  if (filter) { adminFilter = filter.dataset.admFilter; render(); return; }
  const open = t.closest('[data-adm-open]');
  if (open && open.dataset.admOpen) { await admOpen(open.dataset.admOpen); return; }
  const act = t.closest('[data-adm-act]');
  if (act) { await admAct(act.dataset.admAct, act); return; }
  if (t.closest('[data-adm-csv]')) { admCsv(); return; }
  if (t.closest('[data-adm-view]') && adminMember) { admSheet().close(); await switchWorkspace(adminMember.member.userId).catch(e => toast(e.message)); return; }
  if (t.closest('[data-adm-export]') && adminMember) {
    try { const {data} = await api('/api/admin/people/' + encodeURIComponent(adminMember.member.userId) + '/export'); downloadJSON(data || {}, 'stockroom-' + adminMember.member.email.replace(/[^a-z0-9]+/gi, '-') + '.json'); } catch (error) { toast(error.message); }
    return;
  }
  if (t.closest('[data-adm-invite]')) {
    const button = t.closest('[data-adm-invite]'); button.disabled = true;
    try {
      const {results} = await api('/api/admin/invite', {method: 'POST', body: JSON.stringify({emails: document.getElementById('admInviteEmails').value, send: document.getElementById('admInviteSend').checked})});
      adminInviteResults = results; toast(results.length + (results.length === 1 ? ' person' : ' people') + ' invited.'); await loadAdmin(); render();
    } catch (error) { toast(error.message); button.disabled = false; }
    return;
  }
  if (t.closest('[data-adm-promo-stripe]')) {
    const button = t.closest('[data-adm-promo-stripe]'); button.disabled = true;
    try {
      await api('/api/admin/settings', {method: 'PUT', body: JSON.stringify(admPromoFields())});
      const {settings} = await api('/api/admin/promo/stripe', {method: 'POST', body: '{}'});
      adminData.settings = settings; toast('Code created in Stripe. Checkout applies it while the promotion runs.'); await loadAdmin(); render();
    } catch (error) { toast(error.message); button.disabled = false; }
    return;
  }
  if (t.closest('[data-adm-save-settings]')) {
    const button = t.closest('[data-adm-save-settings]'); button.disabled = true;
    try {
      const {settings} = await api('/api/admin/settings', {method: 'PUT', body: JSON.stringify({
        signups_open: document.getElementById('admSignups').checked, free_limit: Number(document.getElementById('admFreeLimit').value), trial_days: Number(document.getElementById('admTrialDays').value),
        announcement: document.getElementById('admAnnouncement').value, announcement_tone: document.getElementById('admTone').value, announcement_on: document.getElementById('admAnnounceOn').checked,
        gmail_cap: Number(document.getElementById('admGmailCap').value), gmail_public: document.getElementById('admGmailPublic').checked, company_number: document.getElementById('admCompanyNumber').value, company_address: document.getElementById('admCompanyAddress').value, ...admPromoFields(),
      pip_off: Boolean(document.getElementById('admPipOff')?.checked), ai_price_in: Number(document.getElementById('admAiIn')?.value) || 0, ai_price_out: Number(document.getElementById('admAiOut')?.value) || 0})});
      adminData.settings = settings; account.announcement = settings.announcement_on === '1' && settings.announcement ? {text: settings.announcement, tone: settings.announcement_tone} : null;
      toast('App settings saved.'); await loadAdmin(); render();
    } catch (error) { toast(error.message); button.disabled = false; }
  }
});
document.addEventListener('input', event => {
  if (event.target.id === 'admSearch') { adminQuery = event.target.value; const list = document.querySelector('.adm-list'); if (list) { const pos = event.target.selectionStart; render(); const box = document.getElementById('admSearch'); box?.focus(); box?.setSelectionRange(pos, pos); } }
  if (event.target.id === 'admActivitySearch') { adminActivityQuery = event.target.value; const pos = event.target.selectionStart; render(); const box = document.getElementById('admActivitySearch'); box?.focus(); box?.setSelectionRange(pos, pos); }
});
document.addEventListener('change', event => { if (event.target.id === 'admSort') { adminSort = event.target.value; render(); } });


function admPromoFields() {
  const v = id => document.getElementById(id)?.value ?? '';
  const ends = v('admPromoEnds');
  return {promo_title: v('admPromoTitle'), promo_text: v('admPromoText'), promo_code: v('admPromoCode'), promo_percent: Number(v('admPromoPercent')) || 0,
    promo_months: Number(v('admPromoMonths')) || 0, promo_ends: ends ? new Date(ends).toISOString() : '', promo_on: Boolean(document.getElementById('admPromoOn')?.checked)};
}

// ---------- Dashboard views: Money, Pip & costs, Ops, Broadcast ----------
const admMoneyFmt = n => '£' + Number(n || 0).toLocaleString('en-GB', {minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2});
const admTile = (label, value, note = '') => '<div class="metric"><span>' + label + '</span><strong>' + value + '</strong><small>' + note + '</small></div>';
// A bar chart from [{date, value}], one bar a day, with a hover title on each.
function admChart(points, {label = '', money = false, height = 90} = {}) {
  if (!points?.length) return '';
  const max = Math.max(1, ...points.map(p => p.value)), w = 300 / points.length, gap = Math.min(2, w * 0.2);
  const bars = points.map((p, i) => { const h = Math.max(p.value ? 2 : 1, Math.round(p.value / max * (height - 6)));
    return '<rect x="' + (i * w + gap / 2).toFixed(2) + '" y="' + (height - h) + '" width="' + Math.max(1, w - gap).toFixed(2) + '" height="' + h + '" rx="1.5"' + (p.value ? '' : ' class="zero"') + '><title>' +
      new Date(p.date).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}) + ': ' + (money ? admMoneyFmt(p.value) : p.value) + '</title></rect>'; }).join('');
  const total = points.reduce((s, p) => s + p.value, 0);
  return '<div class="adm-chart"><svg class="adm-bars" viewBox="0 0 300 ' + height + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + ': ' + (money ? admMoneyFmt(total) : total) + ' over ' + points.length + ' days">' + bars + '</svg>' +
    '<div class="adm-axis"><span>' + new Date(points[0].date).toLocaleDateString('en-GB', {day: 'numeric', month: 'short'}) + '</span><span>Today</span></div></div>';
}
function admBarsList(entries, {money = false, empty = 'Nothing yet.'} = {}) {
  const rows = entries.filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '<p class="footnote">' + empty + '</p>';
  const max = rows[0][1];
  return '<div class="adm-usage">' + rows.slice(0, 14).map(([k, n]) => '<div><span>' + esc(k) + '</span><i><b class="w' + Math.max(1, Math.round(n / max * 20)) + '"></b></i><em>' + (money ? admMoneyFmt(n) : n.toLocaleString('en-GB')) + '</em></div>').join('') + '</div>';
}
function admRange() {
  return '<div class="adm-range" role="group" aria-label="Date range">' + [7, 30, 90].map(d => '<button type="button" data-adm-days="' + d + '" aria-pressed="' + (d === adminDays) + '">' + d + ' days</button>').join('') + '</div>';
}
const admNoDash = () => '<section class="panel"><p>The dashboard numbers didn’t load.</p><button class="secondary" data-adm-reload>Try again</button></section>';
const admPerson = (email, userId, note) => '<button type="button" class="adm-row compact" data-adm-open="' + esc(userId || '') + '"' + (userId ? '' : ' disabled') + '><span class="adm-avatar">' + esc((email || '?')[0].toUpperCase()) + '</span><span class="adm-who"><b>' + esc(email || '') + '</b><small>' + esc(note || '') + '</small></span></button>';

function admMoney() {
  const d = adminData.dash; if (!d) return admNoDash();
  const m = d.money, g = d.growth, promo = adminData.settings.promo_on === '1' && adminData.settings.promo_title;
  return admRange() + '<div class="metrics adm-kpis">' +
    admTile('Monthly revenue', admMoneyFmt(m.mrr), m.monthly + ' monthly · ' + m.yearly + ' yearly') + admTile('Yearly run rate', admMoneyFmt(m.arr), 'MRR × 12') +
    admTile('Paying', m.paying, 'Average ' + admMoneyFmt(m.arpu) + ' a month') + admTile('On a trial', m.trials, m.endingSoon.length + ' ending this week') +
    admTile('Trial to paid', m.conversion == null ? '—' : m.conversion + '%', m.converted + ' of ' + m.trialEnded + ' finished trials') + admTile('Cancelled', m.churned, 'Had a card, now on Free') + '</div>' +
    '<section class="panel"><div class="adm-panel-head"><h2>Sign-ups</h2><span class="footnote">Last ' + d.days + ' days · ' + g.signups.reduce((s, p) => s + p.value, 0) + ' new</span></div>' + admChart(g.signups, {label: 'Sign-ups'}) + '</section>' +
    '<div class="adm-two"><section class="panel"><h2>Trials ending this week</h2>' + (m.endingSoon.length ? m.endingSoon.map(t => admPerson(t.email, t.userId, 'Ends ' + dateGB(t.until) + ' · ' + (t.items || 0) + ' items')).join('') : '<p class="footnote">None this week.</p>') +
    '<p class="footnote">A short personal email the day before a trial ends converts best. Use Broadcast → On a trial.</p></section>' +
    '<section class="panel"><h2>Cancelled</h2>' + (m.churnedList.length ? m.churnedList.map(t => admPerson(t.email, t.userId, 'Last seen ' + ago(t.lastActive))).join('') : '<p class="footnote">Nobody has cancelled.</p>') + '</section></div>' +
    '<div class="adm-two"><section class="panel"><div class="adm-panel-head"><h2>Referrals</h2><span class="footnote">Give a month, get a month</span></div>' +
    '<div class="adm-mini">' + '<div><b>' + g.referrals.joined + '</b><span>joined through a link</span></div><div><b>' + g.referrals.paid + '</b><span>went on to pay</span></div></div>' +
    (g.referrals.top.length ? g.referrals.top.map(r => admPerson(r.email, r.referrer_id, r.joined + ' joined · ' + (r.paid || 0) + ' paid')).join('') : '<p class="footnote">No referrals yet.</p>') + '</section>' +
    '<section class="panel"><h2>Promotion</h2>' + (promo ? '<p><b>' + esc(adminData.settings.promo_title) + '</b><br><span class="footnote">' + esc(adminData.settings.promo_code || 'No code') + ' · ' + esc(adminData.settings.promo_percent) + '% off · ends ' + dateGB(adminData.settings.promo_ends) + (adminData.settings.promo_stripe ? ' · applied at checkout' : ' · not in Stripe yet') + '</span></p>' : '<p class="footnote">No promotion running.</p>') +
    '<button type="button" class="secondary" data-adm-tab="settings">' + (promo ? 'Edit promotion' : 'Start a promotion') + '</button></section></div>';
}

function admPip() {
  const d = adminData.dash; if (!d) return admNoDash();
  const a = d.ai;
  return admRange() + '<div class="metrics adm-kpis">' +
    admTile('AI cost', admMoneyFmt(a.total), 'Estimate, last ' + d.days + ' days') + admTile('Pip calls', a.calls.toLocaleString('en-GB'), 'Every answer, read and write') +
    admTile('Cost per call', a.calls ? admMoneyFmt(Math.round(a.total / a.calls * 1000) / 1000) : '—', 'Average') + admTile('Cost per paying user', d.money.paying ? admMoneyFmt(Math.round(a.total / d.money.paying * 100) / 100) : '—', 'vs ' + admMoneyFmt(d.money.arpu) + ' revenue') + '</div>' +
    (a.off ? '<section class="panel adm-warn"><b>Pip is switched off for everyone.</b> Turn it back on in Settings → Pip.</section>' : '') +
    '<section class="panel"><div class="adm-panel-head"><h2>Spend per day</h2><span class="footnote">$' + a.priceIn + ' in / $' + a.priceOut + ' out per million tokens</span></div>' + admChart(a.perDay, {label: 'AI spend', money: true}) + '</section>' +
    '<div class="adm-two"><section class="panel"><h2>By feature</h2>' + (a.byFeature.length ? '<table class="adm-table"><thead><tr><th>Feature</th><th>Calls</th><th>Tokens</th><th>Cost</th></tr></thead><tbody>' +
      a.byFeature.map(f => '<tr><td>' + esc(f.feature) + '</td><td>' + f.calls.toLocaleString('en-GB') + '</td><td>' + Math.round((f.tokens_in + f.tokens_out) / 1000).toLocaleString('en-GB') + 'k</td><td>' + admMoneyFmt(f.cost) + '</td></tr>').join('') + '</tbody></table>'
      : '<p class="footnote">No Pip calls recorded yet. Costs start counting from this update.</p>') + '</section>' +
    '<section class="panel"><h2>Heaviest users</h2>' + (a.people.length ? a.people.map(p => admPerson(p.email, p.account_id, p.calls + ' calls · ' + Math.round(p.tokens / 1000) + 'k tokens')).join('') : '<p class="footnote">Nobody yet.</p>') + '</section></div>' +
    admAiCard();
}

function admOps() {
  const d = adminData.dash; if (!d) return admNoDash();
  const o = d.ops, t = o.tables, mail = o.mail;
  return admRange() + '<div class="metrics adm-kpis">' +
    admTile('Errors', o.errors.reduce((s, p) => s + p.value, 0), 'Last ' + d.days + ' days') + admTile('Emails in', Object.values(mail.in).reduce((s, n) => s + n, 0), Object.values(mail.updates).reduce((s, n) => s + n, 0) + ' became updates') +
    admTile('Signed-in devices', (t.sessions ?? '—'), (t.push_devices ?? 0) + ' with notifications · ' + (t.passkeys ?? 0) + ' passkeys · ' + (t.passwords ?? 0) + ' passwords') + '</div>' +
    '<section class="panel"><div class="adm-panel-head"><h2>Errors per day</h2><span class="footnote">Server and phones</span></div>' + admChart(o.errors, {label: 'Errors'}) +
    (o.errorPaths.length ? '<table class="adm-table"><thead><tr><th>Where</th><th>Status</th><th>Count</th><th>Last</th></tr></thead><tbody>' + o.errorPaths.map(e => '<tr><td>' + esc(e.path) + '</td><td>' + esc(String(e.status)) + '</td><td>' + e.n + '</td><td>' + ago(e.last) + '</td></tr>').join('') + '</tbody></table>' : '<p class="ai-status ok"><b>✓ No errors in the last week</b></p>') + '</section>' +
    '<div class="adm-two"><section class="panel"><div class="adm-panel-head"><h2>Forwarded emails</h2><span class="footnote">By source</span></div>' + admChart(mail.perDay, {label: 'Emails in', height: 60}) +
      admBarsList(Object.entries(mail.in), {empty: 'No forwarded emails yet. Counting starts with this update.'}) +
      (Object.keys(mail.vintedSeen).length ? '<p class="footnote">Vinted sale emails: ' + (mail.vintedSeen.seen || 0) + ' seen, ' + (mail.vintedSeen.understood || 0) + ' understood.</p>' : '') + '</section>' +
    '<section class="panel"><h2>What people open</h2>' + admBarsList(Object.entries(d.usage.tabs)) + '<h3 class="adm-sub">Actions</h3>' + admBarsList(Object.entries(d.usage.actions)) + '</section></div>' +
    '<div class="adm-two"><section class="panel"><h2>Database</h2><table class="adm-table"><tbody>' + Object.entries(t).map(([k, n]) => '<tr><td>' + esc(k.replace(/_/g, ' ')) + '</td><td>' + (n == null ? '—' : n.toLocaleString('en-GB')) + '</td></tr>').join('') + '</tbody></table></section>' +
    '<section class="panel"><h2>Biggest workspaces</h2>' + (o.biggest.length ? o.biggest.map(b => admPerson(b.email, b.owner_id, Math.round(b.bytes / 1024).toLocaleString('en-GB') + ' KB')).join('') : '<p class="footnote">No workspaces yet.</p>') + '<p class="footnote">D1 rows are capped at about 2 MB; big workspaces are split into parts automatically.</p></section></div>';
}

let adminBroadcast = {segment: 'free', subject: '', body: '', preview: null, busy: false, result: ''};
async function admBroadcastPreview() {
  try { adminBroadcast.preview = await api('/api/admin/broadcast', {method: 'POST', body: JSON.stringify({segment: adminBroadcast.segment, preview: true})}); }
  catch (error) { adminBroadcast.preview = {error: error.message}; }
  if (tab === 'Admin' && adminTab === 'broadcast') render();
}
function admBroadcast() {
  const b = adminBroadcast, p = b.preview;
  if (!p) { void admBroadcastPreview(); }
  const segments = p?.segments || {all: 'Everyone', free: 'Free', trial: 'On a trial', pro: 'Paying for Pro', inactive: 'Not seen for 14 days', empty: 'Never added stock', noemail: 'Haven’t set up email updates'};
  const past = adminData.dash?.ops?.broadcasts || [];
  return '<section class="panel adm-broadcast"><h2>Email your users</h2><p class="footnote">Sent from pip@stockroom.bookednpaid.com with an unsubscribe link. People who turned off emails are skipped.</p>' +
    '<label>Who gets it<select id="admBcSegment">' + Object.entries(segments).map(([k, l]) => '<option value="' + k + '"' + (k === b.segment ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>' +
    '<p class="adm-bc-count" aria-live="polite">' + (!p ? 'Counting…' : p.error ? esc(p.error) : '<b>' + p.count + '</b> ' + (p.count === 1 ? 'person' : 'people') + (p.sample?.length ? ' · e.g. ' + p.sample.slice(0, 3).map(esc).join(', ') : '')) + '</p>' +
    '<label>Subject<input id="admBcSubject" maxlength="120" value="' + esc(b.subject) + '" placeholder="e.g. Stockroom now tracks eBay purchases"></label>' +
    '<label>Message<textarea id="admBcBody" rows="9" maxlength="8000" placeholder="Write it like a note from you. Blank lines make new paragraphs.">' + esc(b.body) + '</textarea></label>' +
    '<div class="adm-inline"><button type="button" class="secondary" data-adm-bc="test"' + (b.busy ? ' disabled' : '') + '>Send me a test</button><button type="button" class="action" data-adm-bc="send"' + (b.busy || !p?.count ? ' disabled' : '') + '>Send to ' + (p?.count ?? '…') + '</button></div>' +
    (b.result ? '<p class="footnote" role="status">' + esc(b.result) + '</p>' : '') + '</section>' +
    '<section class="panel"><h2>Sent before</h2>' + (past.length ? '<table class="adm-table"><thead><tr><th>When</th><th>Subject</th><th>Who</th><th>Sent</th></tr></thead><tbody>' + past.map(x => '<tr><td>' + ago(x.at) + '</td><td>' + esc(x.subject) + '</td><td>' + esc(segments[x.segment] || x.segment) + '</td><td>' + x.sent + '</td></tr>').join('') + '</tbody></table>' : '<p class="footnote">Nothing sent yet.</p>') + '</section>';
}
document.addEventListener('change', event => {
  if (event.target.id === 'admBcSegment') { adminBroadcast.segment = event.target.value; adminBroadcast.preview = null; render(); }
});
document.addEventListener('input', event => {
  if (event.target.id === 'admBcSubject') adminBroadcast.subject = event.target.value;
  if (event.target.id === 'admBcBody') adminBroadcast.body = event.target.value;
});
document.addEventListener('click', async event => {
  const days = event.target.closest('[data-adm-days]');
  if (days) { adminDays = Number(days.dataset.admDays); try { adminData.dash = await api('/api/admin/dashboard?days=' + adminDays); } catch (error) { toast(error.message); } render(); return; }
  const bc = event.target.closest('[data-adm-bc]');
  if (!bc) return;
  const b = adminBroadcast, test = bc.dataset.admBc === 'test';
  if (b.subject.trim().length < 3 || b.body.trim().length < 10) { toast('Write a subject and a message first.'); return; }
  let confirmWord = '';
  if (!test) { confirmWord = prompt('This emails ' + (b.preview?.count || 0) + ' people now. Type SEND to confirm.') || ''; if (confirmWord !== 'SEND') return; }
  b.busy = true; b.result = ''; render();
  try {
    const r = await api('/api/admin/broadcast', {method: 'POST', body: JSON.stringify({segment: b.segment, subject: b.subject, body: b.body, ...(test ? {test: true} : {confirm: confirmWord})})});
    b.result = test ? 'Test sent to ' + r.to + '.' : 'Sent to ' + r.sent + ' of ' + r.of + '.';
    if (!test) { b.subject = ''; b.body = ''; adminData.dash = await api('/api/admin/dashboard?days=' + adminDays).catch(() => adminData.dash); }
  } catch (error) { b.result = error.message; }
  b.busy = false; render();
});
