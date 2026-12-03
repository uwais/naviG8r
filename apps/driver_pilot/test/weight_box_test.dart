// The Weight box groups digits the Indian way as they are typed (hand test, 2 Dec 2026: 900000 next to
// "100000 kg or less" read as the same number), and whatever reads the box ignores the commas.
import 'package:driver_pilot/shipper/shipper_words.dart';
import 'package:driver_pilot/shipper/weight_box.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// [before] with the cursor at [cursorBefore], edited by the keyboard into [after] with the cursor at
/// [cursorAfter], as the box then shows it.
TextEditingValue edit(String before, int cursorBefore, String after,
        int cursorAfter) =>
    const WeightDigitGrouping().formatEditUpdate(
        TextEditingValue(
            text: before,
            selection: TextSelection.collapsed(offset: cursorBefore)),
        TextEditingValue(
            text: after,
            selection: TextSelection.collapsed(offset: cursorAfter)));

/// [digits] typed into an empty box at once, as a paste or a test does.
TextEditingValue typed(String digits) => edit('', 0, digits, digits.length);

void main() {
  test('digits are grouped the Indian way as they are typed', () {
    for (final (digits, shown) in [
      ('5', '5'),
      ('500', '500'),
      ('90000', '90,000'),
      ('100000', '1,00,000'),
      ('900000', '9,00,000'),
      ('', ''),
    ]) {
      expect(typed(digits).text, shown, reason: digits);
      expect(typed(digits).selection.extentOffset, shown.length,
          reason: 'the cursor stays at the end after typing $digits');
    }
  });

  test('one more digit at the end regroups and keeps the cursor at the end',
      () {
    final shown = edit('9,000', 5, '9,0000', 6);
    expect(shown.text, '90,000');
    expect(shown.selection.extentOffset, 6);
  });

  test('a digit typed in the middle keeps the cursor just after it', () {
    final shown = edit('9,00,000', 1, '91,00,000', 2);
    expect(shown.text, '91,00,000');
    expect(shown.selection.extentOffset, 2);
  });

  test('deleting a digit keeps the cursor where the digit was', () {
    final shown = edit('1,00,000', 4, '1,0,000', 3);
    expect(shown.text, '10,000');
    expect(shown.selection.extentOffset, 2, reason: 'just after "10"');
  });

  test('backspace on a comma deletes the digit before it', () {
    final shown = edit('90,000', 3, '90000', 2);
    expect(shown.text, '9,000',
        reason: 'the comma alone would come straight back and the key would seem dead');
    expect(shown.selection.extentOffset, 1, reason: 'just after the 9');
  });

  test('Delete just before a comma deletes the digit after it', () {
    final shown = edit('90,000', 2, '90000', 2);
    expect(shown.text, '9,000',
        reason: 'the comma alone would come straight back and the key would seem dead');
    expect(shown.selection.extentOffset, 3, reason: 'still just after "90"');
    final longer = edit('1,00,000', 1, '100,000', 1);
    expect(longer.text, '10,000');
    expect(longer.selection.extentOffset, 1, reason: 'still just after the 1');
  });

  test('a key other than a digit does nothing, so 2.5 never turns into 25', () {
    for (final (before, after) in [('2', '2.'), ('9,000', '9,000a'), ('', '-5')]) {
      final shown = edit(before, before.length, after, after.length);
      expect(shown.text, before, reason: '$after was refused');
      expect(shown.selection.extentOffset, before.length);
    }
    expect(typed('1500.5').text, '',
        reason: 'a pasted part weight is refused, not read as 15,005');
  });

  test('a pasted weight that already has commas is kept', () {
    expect(typed('1,00,000').text, '1,00,000');
  });

  test('the typed weight is read without its commas', () {
    expect(typedWeightKg('1,00,000'), 100000);
    expect(typedWeightKg('90,000'), 90000);
    expect(typedWeightKg(' 500 '), 500);
    expect(typedWeightKg('500'), 500);
    expect(typedWeightKg(''), isNull);
  });

  test('a weight shows in the box grouped', () {
    expect(weightBoxText(500), '500');
    expect(weightBoxText(90000), '90,000');
    expect(weightBoxText(100000), '1,00,000');
  });

  test('the limit is grouped too, so it never reads like the typed number', () {
    expect(overMaxWeightSentence, 'Enter a weight of 1,00,000 kg or less.');
  });
}
