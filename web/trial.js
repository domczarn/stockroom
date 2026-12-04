'use strict';
// The 21-day Pro trial every new account gets: a heads-up in the bell near the end, and once it's over.
function trialDaysLeft() {
  const t = Date.parse(account?.trialUntil || '');
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - Date.now()) / 864e5)) : null;
}
function trialInboxEntries() {
  if (!account || isReadOnly()) return [];
  const left = trialDaysLeft();
  if (left !== null) {
    if (left > 3) return [{id: 'trial-on', group: 'good', tone: 'good', icon: 'calendar', rank: 9, title: 'Pro is free for ' + left + ' more days',
      text: 'Pip, haul mode and unlimited stock are all on. No card needed.', keys: ['trial-on:' + account.trialUntil.slice(0, 10)], actions: []}];
    return [{id: 'trial-ending', group: left <= 1 ? 'now' : 'soon', tone: left <= 1 ? 'urgent' : 'soon', icon: 'calendar', rank: 3,
      title: left <= 1 ? 'Your Pro trial ends today' : 'Your Pro trial ends in ' + left + ' days',
      text: 'Keep Pip, haul mode and unlimited stock for £5 a month on the yearly plan. If not, you keep everything and go back to Free.',
      keys: ['trial-ending:' + left], actions: [{label: 'Keep Pro', ib: 'go-pro', primary: true}]}];
  }
  const ended = Date.parse(account.trialEnded || '');
  if (account.plan !== 'pro' && Number.isFinite(ended) && Date.now() - ended < 10 * 864e5)
    return [{id: 'trial-ended', group: 'look', tone: 'info', icon: 'calendar', rank: 6, title: 'Your Pro trial has ended',
      text: 'Everything you added stays. Free covers 20 new items a month; Pro brings back Pip and haul mode.',
      keys: ['trial-ended:' + account.trialEnded.slice(0, 10)], actions: [{label: 'See Pro', ib: 'go-pro', primary: true}]}];
  return [];
}
