import { ComponentEntity } from '../types';
import { getComponentPins } from './pinmap';
import { compileCppToJS } from './compiler';

const MCU_TYPES = [
  'arduino_uno',
  'esp32',
  'esp32s3',
  'esp32_cam',
  'raspberry_pi',
  'attiny85',
  'stm32_bluepill',
  'esp8266',
];

export function mapMcuPinIndex(type: string, pin: any): number {
  let p = String(pin).toUpperCase().replace(/^D/, '');
  if (type === 'arduino_uno') {
    const top = ['GND', '13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1'];
    const b1 = ['RST', '3V3', '5V', 'GND', 'GND2', 'VIN'];
    const b2 = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
    if (p === 'TX') p = '1';
    if (p === 'RX') p = '0';
    if (top.includes(p)) return top.indexOf(p);
    if (b1.includes(p)) return b1.indexOf(p) + 14;
    if (b2.includes(p)) return b2.indexOf(p) + 20;
    if (p === 'GND') return 0;
  } else if (type === 'esp32') {
    const left = ['3V3', 'EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', 'GND', '13'];
    const right = ['GND2', '23', '22', 'TX0', 'RX0', '21', 'GND3', '19', '18', '5', '17', '16', '4', '2', '15'];
    if (left.includes(p)) return left.indexOf(p);
    if (right.includes(p)) return right.indexOf(p) + 15;
    if (p === 'GND') return 13;
  } else if (type === 'esp32s3') {
    const left = ['3V3', '3V3', 'RST', '4', '5', '6', '7', '15', '16', '17', '18', '8', '3', '46', '9', '10', '11', '12', '13', '14', '5V', 'GND'];
    const right = ['GND', 'GND', '0', '45', '48', '47', '21', '20', '19', '35', '36', '37', '38', '39', '40', '41', '42', 'TX', 'RX', '2', '1', 'GND'];
    if (left.includes(p)) return left.indexOf(p);
    if (right.includes(p)) return right.indexOf(p) + 22;
    if (p === 'GND') return 21;
  } else if (type === 'esp8266') {
    const left = ['RST', 'ADC', 'EN', '16', '14', '12', '13', 'VCC'];
    const right = ['TX', 'RX', '5', '4', '0', '2', '15', 'GND'];
    if (left.includes(p)) return left.indexOf(p);
    if (right.includes(p)) return right.indexOf(p) + 8;
    if (p === 'GND') return 15;
  } else if (type === 'esp32_cam') {
    const left = ['5V', 'GND', '12', '13', '15', '14', '2', '4'];
    const right = ['3V3', 'U0R', 'U0T', 'GND2', '16', '0', 'VCC', 'GND3'];
    if (left.includes(p)) return left.indexOf(p);
    if (right.includes(p)) return right.indexOf(p) + 8;
    if (p === 'GND') return 1;
  } else if (type === 'attiny85') {
    const left = ['RESET', 'PB3', 'PB4', 'GND'];
    const right = ['VCC', 'PB2', 'PB1', 'PB0'];
    if (left.includes(p)) return left.indexOf(p);
    if (right.includes(p)) return 7 - right.indexOf(p);
  } else if (type === 'stm32_bluepill') {
    const left = [
      'VB', 'PC13', 'PC14', 'PC15', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5',
      'PA6', 'PA7', 'PB0', 'PB1', 'PB10', 'PB11', 'RST', '3V3', 'GND', 'GND',
    ];
    const right = [
      '5V', 'GND', '3V3', 'PA15', 'PA12', 'PA11', 'PA10', 'PA9', 'PA8', 'PB15',
      'PB14', 'PB13', 'PB12', 'PB9', 'PB8', 'PB7', 'PB6', 'PB5', 'PB4', 'PB3',
    ];
    if (left.includes(p)) return left.indexOf(p);
    if (right.includes(p)) return right.indexOf(p) + 20;
  }
  return parseInt(p, 10) || 0;
}

export function stopAllMcus() {
  if ((window as any)._mcus) {
    Object.values((window as any)._mcus).forEach((m: any) => {
      m._abort = true;
      if (m._abortCurrentDelay) m._abortCurrentDelay();
    });
    (window as any)._mcus = {};
  }
  (window as any).mcu_pins_map = {};
}

export function stepMcuSimulation(elements: any[], isSimulating: boolean, globalCode?: string) {
  if (!isSimulating) {
    stopAllMcus();
    return;
  }

  if (!(window as any)._mcus) (window as any)._mcus = {};
  const mcuMap = (window as any)._mcus;
  const mcuPinsMap: Record<string, any[]> = {};

  elements.forEach((c) => {
    if (c.type !== 'component' || !MCU_TYPES.includes(c.componentType)) return;
    const comp = c as ComponentEntity;
    const code = comp.customProps?.code || globalCode || (window as any)._globalAppCode || '';
    let Mcu = mcuMap[comp.id];

    if (!Mcu || Mcu._lastRawCode !== code) {
      if (Mcu) {
        Mcu._abort = true;
        if (Mcu._abortCurrentDelay) Mcu._abortCurrentDelay();
      }
      Mcu = mcuMap[comp.id] = {
        state: {},
        pins: new Array(60).fill(undefined),
        pinModes: new Array(60).fill(1),
        _startTime: Date.now(),
        pinMode: () => {},
        digitalWrite: () => {},
        analogWrite: () => {},
        digitalRead: () => 0,
        analogRead: () => 0,
        map: (x: number, inMin: number, inMax: number, outMin: number, outMax: number) =>
          inMax === inMin ? outMin : Math.round(((x - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin),
        constrain: (x: number, a: number, b: number) => Math.min(b, Math.max(a, x)),
        serialPrint: (txt: any) => {
          window.dispatchEvent(new CustomEvent('mcu-serial', { detail: String(txt) }));
        },
        serialPrintln: (txt: any) => {
          window.dispatchEvent(new CustomEvent('mcu-serial', { detail: String(txt) }));
        },
        OLED: {
          buffer: [] as any[],
          cursorX: 0,
          cursorY: 0,
          size: 1,
          begin: function () {},
          clearDisplay: function () {
            this.buffer = [];
          },
          display: function () {
            (window as any)._oledDisplayBuffer = [...this.buffer];
          },
          setCursor: function (x: number, y: number) {
            this.cursorX = x;
            this.cursorY = y;
          },
          setTextSize: function (s: number) {
            this.size = s;
          },
          print: function (txt: string) {
            this.buffer.push({ text: String(txt), x: this.cursorX, y: this.cursorY, size: this.size });
            this.cursorX += String(txt).length * 6 * this.size;
          },
          println: function (txt: string) {
            this.print(txt);
            this.cursorX = 0;
            this.cursorY += 8 * this.size;
          },
        },
        delay: (ms: number) =>
          new Promise((r) => {
            let aborted = false;
            const timeout = setTimeout(() => {
              if (!aborted) r(undefined);
            }, Math.max(0, ms));
            Mcu._abortCurrentDelay = () => {
              aborted = true;
              clearTimeout(timeout);
              r(undefined);
            };
          }),
        _lastRawCode: code,
      };
    }

    const pType = comp.componentType;
    if (pType === 'arduino_uno') {
      Mcu.pins[0] = 0.0;
      Mcu.pins[15] = 3.3;
      Mcu.pins[16] = 5.0;
      Mcu.pins[17] = 0.0;
      Mcu.pins[18] = 0.0;
      Mcu.pins[19] = 5.0;
    } else if (pType === 'esp32') {
      Mcu.pins[0] = 3.3;
      Mcu.pins[13] = 0.0;
      Mcu.pins[15] = 0.0;
      Mcu.pins[21] = 0.0;
    } else if (pType === 'esp32s3') {
      Mcu.pins[0] = 3.3;
      Mcu.pins[1] = 3.3;
      Mcu.pins[20] = 5.0;
      Mcu.pins[21] = 0.0;
      Mcu.pins[22] = 0.0;
      Mcu.pins[23] = 0.0;
      Mcu.pins[43] = 0.0;
    } else if (pType === 'esp8266') {
      Mcu.pins[7] = 3.3;
      Mcu.pins[15] = 0.0;
    } else if (pType === 'esp32_cam') {
      Mcu.pins[0] = 5.0;
      Mcu.pins[1] = 0.0;
      Mcu.pins[8] = 3.3;
      Mcu.pins[11] = 0.0;
      Mcu.pins[14] = 3.3;
      Mcu.pins[15] = 0.0;
    } else if (pType === 'attiny85') {
      Mcu.pins[3] = 0.0;
      Mcu.pins[4] = 5.0;
    } else if (pType === 'stm32_bluepill') {
      Mcu.pins[17] = 3.3;
      Mcu.pins[18] = 0.0;
      Mcu.pins[19] = 0.0;
      Mcu.pins[20] = 5.0;
      Mcu.pins[21] = 0.0;
      Mcu.pins[22] = 3.3;
    } else if (pType === 'raspberry_pi') {
      Mcu.pins[1] = 5.0;
      Mcu.pins[3] = 5.0;
      Mcu.pins[5] = 0.0;
      Mcu.pins[0] = 3.3;
      Mcu.pins[16] = 3.3;
      Mcu.pins[8] = 0.0;
      Mcu.pins[13] = 0.0;
      Mcu.pins[19] = 0.0;
      Mcu.pins[24] = 0.0;
      Mcu.pins[29] = 0.0;
      Mcu.pins[33] = 0.0;
      Mcu.pins[38] = 0.0;
    }

    const vHigh = ['esp32', 'esp32s3', 'esp32_cam', 'esp8266', 'stm32_bluepill', 'raspberry_pi'].includes(pType) ? 3.3 : 5.0;

    Mcu.pinMode = (pin: any, modeVal: number) => {
      const idx = mapMcuPinIndex(pType, pin);
      Mcu.pinModes[idx] = modeVal;
      if (modeVal === 2) {
        // INPUT_PULLUP
        Mcu.pins[idx] = vHigh;
      } else if (modeVal === 0) {
        // INPUT
        Mcu.pins[idx] = undefined;
      }
    };

    Mcu.digitalWrite = (pin: any, value: number) => {
      const idx = mapMcuPinIndex(pType, pin);
      Mcu.pins[idx] = value ? vHigh : 0;
    };

    Mcu.analogWrite = (pin: any, value: number) => {
      const idx = mapMcuPinIndex(pType, pin);
      const clamped = Math.max(0, Math.min(255, Number(value) || 0));
      Mcu.pins[idx] = (clamped * vHigh) / 255;
    };

    const getPinVoltage = (pin: any) => {
      const pinIndex = mapMcuPinIndex(pType, pin);
      const lastV = (window as any)._lastVoltages;
      if (!lastV) return Mcu.pinModes[pinIndex] === 2 ? vHigh : 0;
      const rad = (comp.rotation * Math.PI) / 180;
      const pList = getComponentPins(comp) || [];
      const pLoc = pList[pinIndex];
      if (pLoc) {
        const px = Math.round((comp.x + pLoc.x * Math.cos(rad) - pLoc.y * Math.sin(rad)) / 5) * 5;
        const py = Math.round((comp.y + pLoc.x * Math.sin(rad) + pLoc.y * Math.cos(rad)) / 5) * 5;
        const v = lastV[`${px},${py}`];
        if (v !== undefined) return v;
      }
      return Mcu.pinModes[pinIndex] === 2 ? vHigh : 0;
    };

    Mcu.analogRead = (pin: any) => {
      const v = getPinVoltage(pin);
      let adc = Math.round((v / vHigh) * 1023);
      if (adc < 0) adc = 0;
      if (adc > 1023) adc = 1023;
      return adc;
    };

    Mcu.digitalRead = (pin: any) => (getPinVoltage(pin) > vHigh * 0.4 ? 1 : 0);

    if (code && typeof code === 'string') {
      try {
        if (!Mcu._compiledCode) {
          const jsCode = compileCppToJS(code);
          Mcu._hasSetup = false;
          Mcu._isLooping = false;
          Mcu._abort = false;

          const fn = new Function(
            'Mcu',
            jsCode + "\nif(Mcu._setup && !Mcu._hasSetup) { Mcu._setup().catch(e => console.warn('Setup Error:', e)); Mcu._hasSetup = true; }",
          );
          fn(Mcu);
          Mcu._compiledCode = true;
        }
        if (Mcu._loop && !Mcu._isLooping && !Mcu._abort) {
          Mcu._isLooping = true;
          Promise.resolve(Mcu._loop())
            .catch((e) => console.warn('Loop Error:', e))
            .finally(() => {
              Mcu._isLooping = false;
            });
        }
      } catch (e) {
        console.warn('MCU Code Error:', e);
      }
    }
    mcuPinsMap[comp.id] = Mcu.pins;
  });

  (window as any).mcu_pins_map = mcuPinsMap;
}
