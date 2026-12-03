// Every box where someone types a weight or truck capacity in kg groups its digits the Indian way as they are typed
// (hand test, 2 Dec 2026: 900000 beside "100000 kg or less" read as the same number). Read it with
// [typedWeightKg], never int.parse: the box holds commas.
import "package:flutter/services.dart";

import "../ui/format.dart";

/// The whole kilograms typed in a Weight box, commas ignored. Null when it holds no number.
int? typedWeightKg(String boxText) =>
    int.tryParse(boxText.replaceAll(",", "").trim());

/// What a Weight box shows for [kilograms]: "90,000".
String weightBoxText(int kilograms) => indianDigitGrouping("$kilograms");

/// Groups the digits and puts the cursor back after the same digit it followed.
class WeightDigitGrouping extends TextInputFormatter {
  const WeightDigitGrouping();

  static final _notADigit = RegExp(r"\D");
  static final _notADigitOrComma = RegExp(r"[^\d,]");

  @override
  TextEditingValue formatEditUpdate(
      TextEditingValue oldValue, TextEditingValue newValue) {
    // Any other key does nothing: dropping the "." would turn a typed 2.5 into 25 with no error.
    if (newValue.text.contains(_notADigitOrComma)) return oldValue;
    final cursor = newValue.selection.isValid
        ? newValue.selection.extentOffset.clamp(0, newValue.text.length)
        : newValue.text.length;
    var digits = newValue.text.replaceAll(_notADigit, "");
    var digitsBeforeCursor =
        newValue.text.substring(0, cursor).replaceAll(_notADigit, "").length;
    // Backspace or Delete that took only a comma would see the comma put straight back, so each takes the digit
    // beyond it.
    final tookOnlyAComma = oldValue.selection.isCollapsed &&
        newValue.text.length == oldValue.text.length - 1 &&
        digits == oldValue.text.replaceAll(_notADigit, "");
    final backspaceTookAComma =
        tookOnlyAComma && cursor == oldValue.selection.extentOffset - 1;
    final deleteTookAComma =
        tookOnlyAComma && cursor == oldValue.selection.extentOffset;
    if (backspaceTookAComma && digitsBeforeCursor > 0) {
      digits = digits.substring(0, digitsBeforeCursor - 1) +
          digits.substring(digitsBeforeCursor);
      digitsBeforeCursor--;
    } else if (deleteTookAComma && digitsBeforeCursor < digits.length) {
      digits = digits.substring(0, digitsBeforeCursor) +
          digits.substring(digitsBeforeCursor + 1);
    }
    final grouped = indianDigitGrouping(digits);
    var offset = 0;
    for (var seen = 0; seen < digitsBeforeCursor; offset++) {
      if (grouped[offset] != ",") seen++;
    }
    return TextEditingValue(
        text: grouped, selection: TextSelection.collapsed(offset: offset));
  }
}
