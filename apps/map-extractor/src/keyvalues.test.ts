import { describe, expect, it } from 'vitest';
import {
  KeyValuesError,
  decodeGameText,
  parseKeyValues,
  parseMapNames,
  parseOverview,
} from './keyvalues';

// Valeurs fictives au format des fichiers overview du jeu.
const OVERVIEW = `"de_test"
{
	"material"	"overviews/de_test"	// texture
	"pos_x"		"-2000"
	"pos_y"		"3000.5"
	"scale"		"4.25"
	"CTSpawn_x"	"0.25"
	"CTSpawn_y"	"0.5"
	"TSpawn_x"	"0.75"
	"TSpawn_y"	"0.125"
	"bombA_x"	"1.5"
	"bombA_y"	"0.5"
	"verticalsections"
	{
		"default" { "AltitudeMax" "10000" "AltitudeMin" "-10000" }
	}
}
`;

describe('KeyValues', () => {
  it('lit sections, commentaires, clés insensibles à la casse', () => {
    const root = parseKeyValues(OVERVIEW);
    const section = root.de_test;
    expect(typeof section).toBe('object');
    if (typeof section === 'object') {
      expect(section.pos_x).toBe('-2000');
      expect(section.ctspawn_x).toBe('0.25');
    }
  });

  it('refuse un texte mal formé', () => {
    expect(() => parseKeyValues('"a" { "b" "c"')).toThrow(KeyValuesError);
    expect(() => parseKeyValues('"a" "b" }')).toThrow(KeyValuesError);
    expect(() => parseKeyValues('"a" "b')).toThrow(KeyValuesError);
  });

  it('décode UTF-8 et UTF-16 LE avec marque d’ordre', () => {
    expect(decodeGameText(Buffer.from('"a" "é"', 'utf8'))).toBe('"a" "é"');
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('"a" "é"', 'utf16le')]);
    expect(decodeGameText(utf16)).toBe('"a" "é"');
  });
});

describe('fichier overview', () => {
  it('calibration et repères convertis dans le repère 1024 (valeurs hors 0–1 ignorées)', () => {
    expect(parseOverview(OVERVIEW)).toEqual({
      posX: -2000,
      posY: 3000.5,
      scale: 4.25,
      markers: [
        { kind: 'ct-spawn', x: 256, y: 512 },
        { kind: 't-spawn', x: 768, y: 128 },
      ],
    });
  });

  it('sans calibration exploitable : rien', () => {
    expect(parseOverview('"de_x" { "pos_x" "1" "pos_y" "2" "scale" "0" }')).toBeNull();
    expect(parseOverview('"de_x" "flat"')).toBeNull();
  });
});

describe('noms des cartes', () => {
  it('lit les clés SFUI_Map_ du fichier de langue', () => {
    const names = parseMapNames(`"lang" { "Tokens" {
      "SFUI_Map_de_test"   "Test Site"
      "SFUI_Map_DE_Other"  "Other"
      "SFUI_Other_key"     "ignored"
    } }`);
    expect(names.get('de_test')).toBe('Test Site');
    expect(names.get('de_other')).toBe('Other');
    expect(names.size).toBe(2);
  });
});
