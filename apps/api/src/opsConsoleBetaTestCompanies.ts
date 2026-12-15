/**
 * The "Test companies" card in the Staff tab of /ops/beta and /admin (owner, 14 Dec 2026): Create a test company with
 * its own reason, then the list of those made. Like opsConsoleBetaStaff.ts, both strings are pasted into that page
 * before its security fingerprints are computed, and the script uses its helpers, so it only works inside it.
 */
import { staffCountryOptions } from "./staffSignIn.ts";

// Plain words for the reason codes the audit record keeps, in the format recordAudit in rbac.ts expects.
const testCompanyReasons = [["LIVE_TESTING", "Live testing"], ["TEAM_TRAINING", "Team training"]] as const;
const option = (code: string, words: string) => `<option value="${code}">${words}</option>`;
const kindOptions = option("", "Choose one") + option("SHIPPER", "Shipper") + option("CARRIER", "Carrier");
const reasonOptions = option("", "Choose a reason") + testCompanyReasons.map(([code, words]) => option(code, words)).join("");

// The error sits beside its box on a wide screen and under it on a phone (.field-row in the stylesheet).
const field = (id: string, label: string, control: string) =>
  `<div class="field-row"><label class="stack"><span class="field-label">${label}</span>${control}</label><div id="${id}Error"></div></div>`;

export const testCompanyMarkup = `
    <section id="testCompanies" class="card span3" aria-labelledby="testCompaniesTitle">
      <div class="head"><h2 id="testCompaniesTitle">Test companies</h2><div class="grow"></div><span id="testCompanyListUpdated" class="caption"></span><button id="testCompanyListReload" class="btn btn-quiet btn-sm" type="button">Reload</button></div>
      <div class="body"><p class="caption">Test companies only see each other. Real companies never see them.</p>
        <p class="caption">Never invite anyone from a real company into a test company.</p></div>
      <div id="testCompaniesOff" class="body" hidden></div>
      <form id="addTestCompanyForm" class="body" novalidate autocomplete="off" aria-labelledby="addTestCompanyTitle" hidden>
        <h3 id="addTestCompanyTitle">Create a test company</h3>
        <p class="caption">It uses pretend money and stays a test company. Use a phone your team holds, with no account yet.</p>
        ${field("addTestCompanyKind", "Shipper or carrier", `<select id="addTestCompanyKind" class="field">${kindOptions}</select>`)}
        ${field("addTestCompanyName", "Company name", '<input id="addTestCompanyName" class="field" autocomplete="off">')}
        ${field("addTestCompanyOwner", "Owner name", '<input id="addTestCompanyOwner" class="field" autocomplete="off">')}
        ${field("addTestCompanyCountry", "Country", `<select id="addTestCompanyCountry" class="field">${staffCountryOptions}</select>`)}
        ${field("addTestCompanyPhone", "Phone", '<input id="addTestCompanyPhone" class="field" inputmode="tel" autocomplete="off">')}
        ${field("addTestCompanyReason", "Reason", `<select id="addTestCompanyReason" class="field">${reasonOptions}</select>`)}
        <div><button id="addTestCompanyButton" class="btn btn-primary" type="submit">Create test company</button></div>
        <div id="addTestCompanyResult"></div>
      </form>
      <div class="sublist">
        <div class="body"><h3>Test companies made so far</h3><p class="caption">Newest first.</p></div>
        <div id="testCompanyListBody"></div>
      </div>
    </section>`;

// No backticks, no dollar-brace and no backslashes in here: this sits inside a template string.
export const testCompanyScript = `
// Whole sentences, so no test company error ever shows a code.
const testCompanyWords = {
  test_company_phone_in_use: 'This number already has an account. A test company needs a number with no account.',
  invalid_company_kind: 'Choose shipper or carrier.',
  invalid_orgDisplayName: 'Enter a company name of up to 100 characters.',
  invalid_fullName: "Enter the owner's name, up to 100 characters.",
  invalid_country_code: 'Choose a country.',
  invalid_phone: 'Phone numbers have 10 digits. Check the number.',
  phone_country_mismatch: 'The number and the country do not match. Check the country.',
  reason_required: 'Choose a reason.',
  staff_write_rate_limited: 'Too many changes in a short time. Wait a few minutes and try again.',
  forbidden: 'Only an admin can create test companies. Reload the page to see your roles.',
  unauthorized: 'Your session has ended. Sign in again.',
};
refusedBeforeChange.push('test_company_phone_in_use', 'invalid_company_kind', 'invalid_orgDisplayName', 'invalid_fullName',
  'invalid_country_code', 'invalid_phone', 'phone_country_mismatch', 'reason_required', 'staff_write_rate_limited');
function testCompanyProblem(error) {
  if (testCompanyWords[error.code]) return testCompanyWords[error.code];
  if (!error.answered) return "The server didn't respond. Reload the list to see whether the company was made.";
  return error.unchanged ? 'That did not work. Nothing changed. Try again.' : 'That did not work, and the page could not tell if it saved. Reload the list first.';
}

async function loadTestCompanies() {
  const admin = can('organization.test_create');
  byId('addTestCompanyForm').hidden = byId('testCompanyListReload').hidden = !admin;
  byId('testCompaniesOff').hidden = admin;
  byId('testCompaniesOff').replaceChildren(admin ? '' : note('Only an admin can create test companies.'));
  if (!admin) { byId('testCompanyListUpdated').textContent = ''; byId('testCompanyListBody').replaceChildren(); return; }
  sectionLoading('testCompanyList', 'test companies');
  let companies;
  try { companies = (await request('/v1/ops/test-companies')).testCompanies; }
  catch (error) { sectionFailed('testCompanyList', 'test companies', error, loadTestCompanies); return; }
  sectionLoaded('testCompanyList');
  byId('testCompanyListBody').replaceChildren(...(companies.length ? companies.map(testCompanyRow) : [element('div', { class: 'body' }, element('p', { text: 'No test companies yet.' }))]));
}

function testCompanyRow(company) {
  const carrier = company.kind === 'CARRIER';
  const approval = carrier ? (company.approved ? ' · Approved' : ' · Not approved yet') : '';
  const owner = company.ownerName || company.ownerPhoneLastFour ? 'owner ' + company.ownerName + ', ' + company.ownerCountryCode + ' number ending ' + company.ownerPhoneLastFour : 'no owner';
  return element('article', { class: 'body', 'aria-label': company.companyName },
    element('strong', { text: company.companyName }),
    element('div', { class: 'caption', text: (carrier ? 'Carrier' : 'Shipper') + ' · ' + owner + approval }));
}

const addTestCompanyFields = { Kind: 'addTestCompanyKind', Name: 'addTestCompanyName', Owner: 'addTestCompanyOwner', Country: 'addTestCompanyCountry', Phone: 'addTestCompanyPhone', Reason: 'addTestCompanyReason' };
const addTestCompanyFieldFor = { invalid_company_kind: 'Kind', invalid_orgDisplayName: 'Name', invalid_fullName: 'Owner', invalid_country_code: 'Country',
  invalid_phone: 'Phone', phone_country_mismatch: 'Phone', test_company_phone_in_use: 'Phone', reason_required: 'Reason' };
function addTestCompanyError(name, words) {
  byId(addTestCompanyFields[name]).setAttribute('aria-invalid', 'true');
  byId('addTestCompany' + name + 'Error').replaceChildren(message('err', words));
}
// Fields are checked in the order they are shown, and focus goes to the first one that needs an answer.
byId('addTestCompanyForm').onsubmit = async event => {
  event.preventDefault();
  for (const name of Object.keys(addTestCompanyFields)) { byId('addTestCompany' + name + 'Error').replaceChildren(); byId(addTestCompanyFields[name]).removeAttribute('aria-invalid'); }
  byId('addTestCompanyResult').replaceChildren();
  const answers = { kind: byId('addTestCompanyKind').value, companyName: byId('addTestCompanyName').value.trim(), ownerName: byId('addTestCompanyOwner').value.trim(),
    countryCode: byId('addTestCompanyCountry').value, phone: byId('addTestCompanyPhone').value.trim() };
  const reasonCode = byId('addTestCompanyReason').value;
  const problems = [!answers.kind && ['Kind', 'Choose shipper or carrier.'], !answers.companyName && ['Name', 'Enter the company name.'],
    !answers.ownerName && ['Owner', "Enter the owner's name."], !answers.phone && ['Phone', "Enter the owner's phone number."], !reasonCode && ['Reason', 'Choose a reason.']].filter(Boolean);
  if (problems.length) {
    problems.forEach(([name, words]) => addTestCompanyError(name, words));
    return byId(addTestCompanyFields[problems[0][0]]).focus();
  }
  const button = byId('addTestCompanyButton'), locked = [...Object.values(addTestCompanyFields), 'addTestCompanyButton'].map(byId);
  locked.forEach(control => { control.disabled = true; });
  busy(button, 'Creating…');
  let created, failure;
  try { created = (await request('/v1/ops/test-companies', 'POST', answers, { 'x-reason-code': reasonCode })).testCompany; }
  catch (error) { failure = error; }
  // Unlocked before any focus moves: a browser does not focus a disabled control.
  idle(button);
  locked.forEach(control => { control.disabled = false; });
  if (failure) {
    const name = addTestCompanyFieldFor[failure.code];
    if (name) { addTestCompanyError(name, testCompanyProblem(failure)); byId(addTestCompanyFields[name]).focus(); }
    else { byId('addTestCompanyResult').replaceChildren(message('err', testCompanyProblem(failure))); button.focus(); }
    return;
  }
  for (const id of ['addTestCompanyKind', 'addTestCompanyName', 'addTestCompanyOwner', 'addTestCompanyPhone', 'addTestCompanyReason']) byId(id).value = '';
  const done = message('ok', created.companyName + ' is a test company. Its owner signs in with ' + created.ownerPhone + '.');
  done.tabIndex = -1;
  byId('addTestCompanyResult').replaceChildren(done);
  done.focus();
  await loadTestCompanies();
};
byId('testCompanyListReload').onclick = () => run(loadTestCompanies, "Couldn't reload");
`;
