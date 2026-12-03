// The Weight box on Search by route and on Post a load groups its digits the Indian way as they are typed
// (hand test, 2 Dec 2026: 900000 beside "100000 kg or less" read as the same number). Read it with
// [typedWeightKg], never int.parse: the box holds commas.
import "package:flutter/services.dart";

import "../ui/format.dart";

/// The whole kilograms typed in a Weight box, commas ignored. Null when it holds no number.
int? typedWeightKg(String boxText) =>
    int.tryParse(boxText.replaceAll(",", "").trim());

/// What a Weight box shows for [kilograms]: "90,000".
String weightBoxText(int kilograms) => indianDigitGrouping("$kilograms");

/// Keeps only digits, groups them, and puts the cursor back after the same digit it followed.
class WeightDigitGrouping extends TextInputFormatter {
  const WeightDigitGrouping();

  static final _notADigit = RegExp(r"\D");

  @override
  TextEditingValue formatEditUpdate(
      TextEditingValue oldValue, TextEditingValue newValue) {
    final cursor = newValue.selection.isValid
        ? newValue.selection.extentOffset.clamp(0, newValue.text.length)
        : newValue.text.length;
    var digits = newValue.text.replaceAll(_notADigit, "");
    var digitsBeforeCursor =
        newValue.text.substring(0, cursor).replaceAll(_notADigit, "").length;
    // Backspace that took only a comma would see the comma put straight back, so it takes the digit before.
    final backspaceTookAComma = oldValue.selection.isCollapsed &&
        cursor == oldValue.selection.extentOffset - 1 &&
        newValue.text.length == oldValue.text.length - 1 &&
        digits == oldValue.text.replaceAll(_notADigit, "");
    if (backspaceTookAComma && digitsBeforeCursor > 0) {
      digits = digits.substring(0, digitsBeforeCursor - 1) +
          digits.substring(digitsBeforeCursor);
      digitsBeforeCursor--;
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
