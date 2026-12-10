/**
 * The Work and Staff tabs of /ops/beta, which /admin also serves (owner, 2 Dec 2026). The two panels they show,
 * workPanel and staffPanel, are in opsConsoleBeta.ts. Like opsConsoleBetaStaff.ts, both strings are pasted into that
 * page before its security fingerprints are computed, and the script uses its helpers, so it only works inside it.
 */

export const tabBarMarkup = `
  <div id="tabs" class="tabs" role="tablist" aria-label="Parts of this page" hidden>
    <button id="tabWork" class="tab" type="button" role="tab" aria-controls="workPanel" aria-selected="true">Work</button>
    <button id="tabStaff" class="tab" type="button" role="tab" aria-controls="staffPanel" aria-selected="false" tabindex="-1">Staff</button>
  </div>`;

// No backticks, no dollar-brace and no backslashes in here: this sits inside a template string.
export const tabScript = `
// Staff is a tab only for those who can change staff; with one tab left there is no tab bar.
const tabs = { work: [byId('tabWork'), byId('workPanel')], staff: [byId('tabStaff'), byId('staffPanel')] };
function showTabs(staffAllowed) {
  byId('tabs').hidden = byId('tabStaff').hidden = !staffAllowed;
  for (const [, panel] of Object.values(tabs)) { if (staffAllowed) panel.setAttribute('role', 'tabpanel'); else panel.removeAttribute('role'); }
  chooseTab(staffAllowed && location.hash === '#staff' ? 'staff' : 'work');
}
function chooseTab(name) {
  for (const [tabName, [tab, panel]] of Object.entries(tabs)) {
    tab.setAttribute('aria-selected', String(tabName === name));
    tab.tabIndex = tabName === name ? 0 : -1;
    panel.hidden = tabName !== name;
  }
}
// Switching only shows what is already loaded. The address keeps the tab for a reload, without a Back step per switch.
function pickTab(name) { chooseTab(name); tabs[name][0].focus(); history.replaceState(null, '', '#' + name); }
byId('tabWork').onclick = () => pickTab('work');
byId('tabStaff').onclick = () => pickTab('staff');
byId('tabs').onkeydown = event => {
  const names = Object.keys(tabs), at = names.findIndex(name => tabs[name][0].getAttribute('aria-selected') === 'true');
  const next = { ArrowRight: at + 1, ArrowLeft: at - 1 + names.length, Home: 0, End: names.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  pickTab(names[next % names.length]);
};
`;
