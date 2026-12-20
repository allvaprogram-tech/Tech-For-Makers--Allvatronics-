export function compileCppToJS(code: string): string {
  let jsCode = code
    .replace(/#include\s+[<"][^>"]+[>"]/g, '// include')
    .replace(/#define\s+([a-zA-Z0-9_]+)\s+([^\n]+)/g, 'const $1 = $2;')

    // Remove C-style type casts e.g. (int)x -> x
    .replace(/\(\s*(int|float|double|String|bool|char|byte|long|short)\s*\)/g, '')

    // Map standard Arduino structure
    .replace(/\bvoid\s+setup\s*\(\s*\)\s*\{/g, 'Mcu._setup = async function() {')
    .replace(/\bvoid\s+loop\s*\(\s*\)\s*\{/g, 'Mcu._loop = async function() {')

    // Map custom functions and remove argument types
    .replace(/\b(void|int|float|double|String|bool|char|byte|long|short)\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s*\{/g, (_match, _p1, p2, p3) => {
      const params = p3.replace(/\b(const\s+)?(unsigned\s+)?(int|float|double|String|bool|char|byte|long|short)\s+/g, '');
      return `async function ${p2}(${params}) {`;
    })

    // Map variable declarations (including inside for loops)
    .replace(/\bconst\s+(unsigned\s+)?(int|float|double|String|bool|char|byte|long|short)\s+/g, 'const ')
    .replace(/\bunsigned\s+(int|long|char|short|byte)\s+/g, 'let ')
    .replace(/\b(int|float|double|String|bool|char|byte|long|short)\s+/g, 'let ')

    // Support Serial monitor output
    .replace(/Serial\.println\(/g, 'Mcu.serialPrintln(')
    .replace(/Serial\.print\(/g, 'Mcu.serialPrint(')
    .replace(/Serial\.begin\([^)]*\);?/g, '')

    // Delays & timing (adds await + abort guard)
    .replace(/delay\(([^)]+)\);?/g, 'await Mcu.delay(Number($1) || 0); if(Mcu._abort) return;')
    .replace(/delayMicroseconds\(([^)]+)\);?/g, 'await Mcu.delay(Math.max(1, (Number($1) || 0) / 1000)); if(Mcu._abort) return;')
    .replace(/millis\(\)/g, '(Date.now() - (Mcu._startTime || Date.now()))')

    // Yield inside while loops so tight loops never freeze UI
    .replace(/\bwhile\s*\(([^)]+)\)\s*\{/g, 'while ($1) { await Mcu.delay(15); if(Mcu._abort) return;')

    // Arduino helper math functions
    .replace(/\bmap\s*\(/g, 'Mcu.map(')
    .replace(/\bconstrain\s*\(/g, 'Mcu.constrain(')

    // MCU I/O & tone calls
    .replace(/\bpinMode\(/g, 'Mcu.pinMode(')
    .replace(/\bdigitalWrite\(/g, 'Mcu.digitalWrite(')
    .replace(/\bdigitalRead\(/g, 'Mcu.digitalRead(')
    .replace(/\banalogWrite\(/g, 'Mcu.analogWrite(')
    .replace(/\banalogRead\(/g, 'Mcu.analogRead(')
    .replace(/\btone\(([^,]+),\s*([^,)]+)(?:,\s*([^)]+))?\);?/g, 'Mcu.analogWrite($1, 128);')
    .replace(/\bnoTone\(([^)]+)\);?/g, 'Mcu.digitalWrite($1, 0);')

    // OLED display support
    .replace(/Adafruit_SSD1306\s+([a-zA-Z0-9_]+)[^;]*;/g, 'const $1 = Mcu.OLED;')
    .replace(/([a-zA-Z0-9_]+)\.begin\([^)]*\);?/g, '$1.begin();')
    .replace(/([a-zA-Z0-9_]+)\.clearDisplay\(\);?/g, '$1.clearDisplay();')
    .replace(/([a-zA-Z0-9_]+)\.display\(\);?/g, '$1.display();')
    .replace(/([a-zA-Z0-9_]+)\.setCursor\(([^)]+)\);?/g, '$1.setCursor($2);')
    .replace(/([a-zA-Z0-9_]+)\.setTextSize\(([^)]+)\);?/g, '$1.setTextSize($2);')
    .replace(/([a-zA-Z0-9_]+)\.setTextColor\([^)]+\);?/g, '')
    .replace(/([a-zA-Z0-9_]+)\.print\(([^)]+)\);?/g, '$1.print($2);')
    .replace(/([a-zA-Z0-9_]+)\.println\(([^)]+)\);?/g, '$1.println($2);')

    // Pin constants A0..A5 preserved as strings if unquoted
    .replace(/\b(A[0-5])\b/g, '"$1"')

    // Logic Constants
    .replace(/\bHIGH\b/g, '1')
    .replace(/\bLOW\b/g, '0')
    .replace(/\bOUTPUT\b/g, '1')
    .replace(/\bINPUT\b/g, '0')
    .replace(/\bINPUT_PULLUP\b/g, '2');

  return jsCode;
}
