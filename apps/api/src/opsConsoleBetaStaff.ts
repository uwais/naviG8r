/**
 * The "NaviG8r staff" card of /ops/beta, which /admin also serves: Add staff first, with its own reason, then the
 * staff list, where each row saves on its own and is redrawn from the server's reply, so unsaved ticks in other rows
 * stay as they are. Errors show at the field or row that caused them. Like opsConsoleBetaTripCancels.ts, both strings
 * are pasted into that page before its security fingerprints are computed, and the script uses its helpers, so it
 * only works inside it.
 */
import { staffCountryOptions } from "./staffSignIn.ts";

// Plain words for the reason codes the audit record keeps. Each code keeps the format recordAudit in rbac.ts expects.
const staffReasons = [["NEW_STAFF", "New staff"], ["ROLE_CHANGE", "Role change"], ["STAFF_LEFT", "Left NaviG8r"]] as const;
const reasonOptions = '<option value="">Choose a reason</option>' + staffReasons.map(([code, words]) => `<option value="${code}">${words}</option>`).join("");

// The error sits beside its box on a wide screen and under it on a phone (.field-row in the stylesheet).
const field = (id: string, label: string, control: string) =>
  `<div class="field-row"><label class="stack"><span class="field-label">${label}</span>${control}</label><div id="${id}Error"></div></div>`;

export const staffMarkup = `
    <section id="staff" class="card span3" aria-labelledby="staffTitle">
      <div class="head"><h2 id="staffTitle">NaviG8r staff</h2><span id="staffListCount" class="caption"></span><div class="grow"></div><span id="staffListUpdated" class="caption"></span><button id="staffListReload" class="btn btn-quiet btn-sm" type="button">Reload</button></div>
      <div id="staffOff" class="body" hidden></div>
      <form id="addStaffForm" class="body" novalidate autocomplete="off" aria-labelledby="addStaffTitle" hidden>
        <h3 id="addStaffTitle">Add staff</h3>
        <p class="caption">They sign in here with their phone. Shipper and carrier numbers cannot be staff.</p>
        ${field("addStaffName", "Name", '<input id="addStaffName" class="field" autocomplete="off">')}
        ${field("addStaffCountry", "Country", `<select id="addStaffCountry" class="field">${staffCountryOptions}</select>`)}
        ${field("addStaffPhone", "Phone", '<input id="addStaffPhone" class="field" inputmode="tel" autocomplete="off">')}
        <div class="field-row"><fieldset><legend class="field-label">Roles</legend>
          <div><label class="choice"><input type="checkbox" id="addStaffOPS" value="OPS">Operations</label><label class="choice"><input type="checkbox" id="addStaffFINANCE" value="FINANCE">Finance</label></div>
          <span class="caption">Operations: trips, carriers and support. Finance: payments and payouts.</span></fieldset><div id="addStaffRolesError"></div></div>
        ${field("addStaffReason", "Reason", `<select id="addStaffReason" class="field">${reasonOptions}</select>`)}
        <div><button id="addStaffButton" class="btn btn-primary" type="submit">Add staff</button></div>
        <div id="addStaffResult"></div>
      </form>
      <div class="sublist">
        <div class="body"><h3>Staff list</h3><p class="caption">Each row saves on its own. To make someone an admin, tick Admin in their row.</p></div>
        <div id="staffListBody"></div>
      </div>
    </section>`;

// No backticks, no dollar-brace and no backslashes in here: this sits inside a template string.
export const staffScript = `
const staffReasons = ${JSON.stringify(staffReasons)};
const staffRoleWords = { ADMIN: 'Admin', OPS: 'Operations', FINANCE: 'Finance' };
// Whole sentences, so no staff error ever shows a code.
const staffWords = {
  already_staff: 'This person is already staff. Change their roles in their row in the staff list.',
  staff_number_has_customer_account: 'This number belongs to a shipper or carrier account. Staff need a different number.',
  staff_name_mismatch: 'This number already has an account under a different name. Check the number, or ask the person for the name on their account.',
  admin_needs_existing_staff: 'Add the person first, then tick Admin in their row.',
  cannot_revoke_last_admin: 'NaviG8r needs at least one admin. Make someone else an admin first.',
  reason_required: 'Choose a reason.',
  invalid_role: 'Tick at least one role.',
  invalid_phone: 'Phone numbers have 10 digits. Check the number.',
  phone_country_mismatch: 'The number and the country do not match. Check the country.',
  invalid_country_code: 'Choose a country.',
  invalid_fullName: 'Enter a name of up to 100 characters.',
  account_inactive: 'This account was turned off and cannot be added.',
  staff_write_rate_limited: 'Too many changes in a short time. Wait a few minutes and try again.',
  not_found: 'This person is no longer on the staff list. Reload the staff list.',
  membership_inactive: "This person's staff access is switched off. Reload the staff list.",
  forbidden: 'Only an admin can change staff. Reload the page to see your roles.',
  unauthorized: 'Your session has ended. Sign in again.',
};
refusedBeforeChange.push('already_staff', 'staff_number_has_customer_account', 'staff_name_mismatch', 'admin_needs_existing_staff', 'reason_required',
  'invalid_phone', 'phone_country_mismatch', 'invalid_country_code', 'invalid_fullName', 'account_inactive', 'staff_write_rate_limited');
function staffProblem(error) {
  if (staffWords[error.code]) return staffWords[error.code];
  if (!error.answered) return "The server didn't respond. Reload the staff list to see what was saved.";
  return error.unchanged ? 'That did not work. Nothing changed. Try again.' : "That did not work, and the page couldn't confirm whether it was saved. Reload the staff list before trying again.";
}
const staffRoleList = roles => inWords(roles.map(role => staffRoleWords[role] || 'another role'));
let staffCount = 0;
function showStaffCount() { byId('staffListCount').textContent = staffCount + (staffCount === 1 ? ' person' : ' people'); }

async function loadStaff() {
  const admin = can('user.role_manage');
  byId('addStaffForm').hidden = byId('staffListReload').hidden = !admin;
  byId('staffOff').hidden = admin;
  byId('staffOff').replaceChildren(admin ? '' : note('Only an admin can add or change NaviG8r staff. You hold ' + inWords(principal.roles) + '.'));
  if (!admin) { byId('staffListCount').textContent = byId('staffListUpdated').textContent = ''; byId('staffListBody').replaceChildren(); return; }
  sectionLoading('staffList', 'the staff list');
  let staff;
  try { staff = (await request('/v1/ops/staff')).staff; }
  catch (error) { byId('staffListCount').textContent = ''; sectionFailed('staffList', 'the staff list', error, loadStaff); return; }
  sectionLoaded('staffList');
  staffCount = staff.length;
  showStaffCount();
  byId('staffListBody').replaceChildren(...staff.map(member => drawStaffRow(element('article', { 'aria-label': member.fullName }), member)));
}

// Draws one row from the server's view of that person. Saving redraws only this row, from the server's reply.
function drawStaffRow(row, member, outcome) {
  const boxes = Object.keys(staffRoleWords).map(role => Object.assign(element('input', { type: 'checkbox' }), { value: role, checked: member.roles.includes(role) }));
  const reasonId = 'staff-' + member.userId + '-reason';
  const reason = element('select', { class: 'field', 'aria-labelledby': reasonId }, [['', 'Choose a reason'], ...staffReasons].map(([code, words]) => Object.assign(element('option', { text: words }), { value: code })));
  const rolesError = element('div'), reasonError = element('div'), result = element('div');
  const notSaved = element('span', { class: 'caption', text: 'Not saved yet', hidden: true });
  const save = element('button', { class: 'btn btn-primary btn-sm', type: 'button', text: 'Save roles' });
  const remove = element('button', { class: 'btn btn-danger btn-sm', type: 'button', text: 'Remove from staff' });
  const ticked = () => boxes.filter(box => box.checked).map(box => box.value);
  const showNotSaved = () => { notSaved.hidden = ticked().join() === Object.keys(staffRoleWords).filter(role => member.roles.includes(role)).join(); };
  boxes.forEach(box => { box.onchange = showNotSaved; });
  const controls = { boxes, reason, rolesError, reasonError, result, save, remove, showNotSaved };
  save.onclick = () => changeStaffRoles(row, member, controls, ticked(), save);
  remove.onclick = () => changeStaffRoles(row, member, controls, [], remove);
  row.replaceChildren(
    element('div', { class: 'row top' },
      element('div', { class: 'stack grow' }, element('strong', { text: member.fullName }), element('span', { class: 'caption', text: member.countryCode + ' number ending ' + member.phoneLastFour })),
      element('div', { class: 'row center' }, member.roles.map(role => roleChip(staffRoleWords[role] || 'Another role')))),
    element('div', { class: 'field-row' },
      element('fieldset', {}, element('legend', { class: 'field-label', text: 'Roles' }), element('div', {}, boxes.map(box => element('label', { class: 'choice' }, box, staffRoleWords[box.value])))),
      rolesError),
    element('div', { class: 'field-row' },
      element('label', { class: 'stack' }, element('span', { id: reasonId, class: 'field-label' }, 'Reason', element('span', { class: 'visually-hidden', text: ' for ' + member.fullName })), reason),
      reasonError),
    element('div', { class: 'row center' }, save, remove, notSaved),
    result);
  if (outcome) result.append(outcome);
  return row;
}

// Fields are checked in the order they are shown, and focus goes to the first one that needs an answer.
async function changeStaffRoles(row, member, controls, roles, button) {
  const { boxes, reason, rolesError, reasonError, result, save, remove } = controls;
  const removing = button === remove;
  for (const place of [rolesError, reasonError, result]) place.replaceChildren();
  reason.removeAttribute('aria-invalid');
  if (!removing && !roles.length) {
    rolesError.append(message('err', 'Tick at least one role. To take ' + member.fullName + ' off staff, use Remove from staff.'));
    return boxes[0].focus();
  }
  if (!reason.value) {
    reason.setAttribute('aria-invalid', 'true');
    reasonError.append(message('err', 'Choose a reason.'));
    return reason.focus();
  }
  const locked = [...boxes, reason, save, remove];
  locked.forEach(control => { control.disabled = true; });
  busy(button, removing ? 'Removing…' : 'Saving…');
  let saved;
  try { saved = (await request('/v1/ops/staff/' + encodeURIComponent(member.userId), 'PUT', { roles }, { 'x-reason-code': reason.value })).staffMember; }
  catch (error) {
    idle(button);
    locked.forEach(control => { control.disabled = false; });
    // Refused, so the server still has the roles this row was drawn with.
    if (error.unchanged) { boxes.forEach(box => { box.checked = member.roles.includes(box.value); }); controls.showNotSaved(); }
    result.append(message('err', staffProblem(error)));
    return button.focus();
  }
  idle(button);
  locked.forEach(control => { control.disabled = false; });
  const yourself = member.userId === me.user.id;
  if (yourself && !saved.roles.includes('ADMIN')) return reloadAfterOwnChange();
  let done;
  if (!saved.roles.length) {
    done = message('ok', saved.fullName + ' is no longer staff.');
    row.replaceChildren(done);
    staffCount -= 1;
    showStaffCount();
  } else {
    done = message('ok', 'Saved. ' + saved.fullName + ' now has ' + staffRoleList(saved.roles) + '.' + (yourself ? ' Your own roles changed. Reload the page to use them.' : ''));
    drawStaffRow(row, saved, done);
  }
  done.tabIndex = -1;
  done.focus();
}

// Without Admin this card no longer works for you, so the whole page is redrawn for the roles you now hold.
async function reloadAfterOwnChange() {
  const saved = message('ok', 'Saved. You are no longer an admin, so the page now shows only what your roles allow.');
  try { await loadWorkspace(); }
  catch { byId('pageMessage').replaceChildren(message('ok', 'Saved. Reload the page to see what your roles now allow.')); return; }
  saved.tabIndex = -1;
  byId('pageMessage').replaceChildren(saved);
  saved.focus();
}

const addStaffFields = { Name: 'addStaffName', Country: 'addStaffCountry', Phone: 'addStaffPhone', Roles: 'addStaffOPS', Reason: 'addStaffReason' };
const addStaffFieldFor = { invalid_fullName: 'Name', staff_name_mismatch: 'Name', invalid_country_code: 'Country', invalid_phone: 'Phone', phone_country_mismatch: 'Phone',
  staff_number_has_customer_account: 'Phone', already_staff: 'Phone', account_inactive: 'Phone', invalid_role: 'Roles', admin_needs_existing_staff: 'Roles', reason_required: 'Reason' };
function addStaffError(name, words) {
  if (name !== 'Roles') byId(addStaffFields[name]).setAttribute('aria-invalid', 'true');
  byId('addStaff' + name + 'Error').replaceChildren(message('err', words));
}
byId('addStaffForm').onsubmit = async event => {
  event.preventDefault();
  for (const name of Object.keys(addStaffFields)) { byId('addStaff' + name + 'Error').replaceChildren(); byId(addStaffFields[name]).removeAttribute('aria-invalid'); }
  byId('addStaffResult').replaceChildren();
  const fullName = byId('addStaffName').value.trim(), phone = byId('addStaffPhone').value.trim(), countryCode = byId('addStaffCountry').value, reasonCode = byId('addStaffReason').value;
  const roles = ['OPS', 'FINANCE'].filter(role => byId('addStaff' + role).checked);
  const problems = [!fullName && ['Name', "Enter the person's name."], !phone && ['Phone', 'Enter their phone number.'], !roles.length && ['Roles', 'Tick at least one role.'], !reasonCode && ['Reason', 'Choose a reason.']].filter(Boolean);
  if (problems.length) {
    problems.forEach(([name, words]) => addStaffError(name, words));
    return byId(addStaffFields[problems[0][0]]).focus();
  }
  const button = byId('addStaffButton'), locked = [...Object.values(addStaffFields), 'addStaffFINANCE', 'addStaffButton'].map(byId);
  locked.forEach(control => { control.disabled = true; });
  busy(button, 'Adding…');
  let added, failure;
  try { added = (await request('/v1/ops/staff', 'POST', { fullName, phone, countryCode, roles }, { 'x-reason-code': reasonCode })).staffMember; }
  catch (error) { failure = error; }
  // Unlocked before any focus moves: a browser does not focus a disabled control.
  idle(button);
  locked.forEach(control => { control.disabled = false; });
  if (failure) {
    const name = addStaffFieldFor[failure.code];
    if (name) { addStaffError(name, staffProblem(failure)); byId(addStaffFields[name]).focus(); }
    else { byId('addStaffResult').replaceChildren(message('err', staffProblem(failure))); button.focus(); }
    return;
  }
  byId('addStaffName').value = byId('addStaffPhone').value = byId('addStaffReason').value = '';
  roles.forEach(role => { byId('addStaff' + role).checked = false; });
  const done = message('ok', added.fullName + ' is now staff. They can sign in on this page with their phone.');
  done.tabIndex = -1;
  byId('addStaffResult').replaceChildren(done);
  done.focus();
  // On top, right under Add staff, and without redrawing the rows already there.
  byId('staffListBody').replaceChildren(drawStaffRow(element('article', { 'aria-label': added.fullName }), added), ...byId('staffListBody').children);
  staffCount += 1;
  showStaffCount();
};
byId('staffListReload').onclick = () => run(loadStaff, "Couldn't reload");
`;
