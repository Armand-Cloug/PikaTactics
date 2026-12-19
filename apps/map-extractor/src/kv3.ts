/**
 * Lecteur KeyValues3 au format texte (sortie de Source2Viewer-CLI pour les
 * fichiers `.vdata_c`). Couvre objets, tableaux, chaînes (dont multilignes),
 * nombres, booléens, `null`, valeurs typées (`resource_name:"…"`) et
 * commentaires. Profondeur et taille bornées : l'entrée vient d'un fichier du
 * jeu, mais le lecteur reste défensif.
 */
export type Kv3Value = string | number | boolean | null | Kv3Value[] | { [key: string]: Kv3Value };
export type Kv3Object = { [key: string]: Kv3Value };

export class Kv3Error extends Error {
  override readonly name = 'Kv3Error';
}

const MAX_DEPTH = 32;
const MAX_LENGTH = 8 * 1024 * 1024;

class Reader {
  private index = 0;

  constructor(private readonly text: string) {}

  private fail(message: string): never {
    const line = this.text.slice(0, this.index).split('\n').length;
    throw new Kv3Error(`${message} (ligne ${line})`);
  }

  private skip(): void {
    for (;;) {
      const char = this.text[this.index];
      if (char === undefined) return;
      if (char === ' ' || char === '\t' || char === '\n' || char === '\r') {
        this.index += 1;
      } else if (this.text.startsWith('//', this.index)) {
        const end = this.text.indexOf('\n', this.index);
        this.index = end === -1 ? this.text.length : end + 1;
      } else if (this.text.startsWith('/*', this.index)) {
        const end = this.text.indexOf('*/', this.index + 2);
        if (end === -1) this.fail('Commentaire non fermé');
        this.index = end + 2;
      } else if (this.text.startsWith('<!--', this.index)) {
        const end = this.text.indexOf('-->', this.index + 4);
        if (end === -1) this.fail('En-tête non fermé');
        this.index = end + 3;
      } else {
        return;
      }
    }
  }

  private peek(): string | undefined {
    this.skip();
    return this.text[this.index];
  }

  private expect(char: string): void {
    if (this.peek() !== char) this.fail(`« ${char} » attendu`);
    this.index += 1;
  }

  private string(): string {
    if (this.text.startsWith('"""', this.index)) {
      const end = this.text.indexOf('"""', this.index + 3);
      if (end === -1) this.fail('Chaîne multiligne non fermée');
      const value = this.text
        .slice(this.index + 3, end)
        .replace(/^\r?\n/, '')
        .replace(/\r?\n$/, '');
      this.index = end + 3;
      return value;
    }
    this.index += 1;
    let value = '';
    for (;;) {
      const char = this.text[this.index];
      if (char === undefined || char === '\n') this.fail('Chaîne non fermée');
      this.index += 1;
      if (char === '"') return value;
      if (char === '\\') {
        const next = this.text[this.index];
        this.index += 1;
        value += next === 'n' ? '\n' : next === 't' ? '\t' : (next ?? '');
      } else {
        value += char;
      }
    }
  }

  private word(): string {
    const match = /^[A-Za-z0-9_.+\-:|]+/.exec(this.text.slice(this.index, this.index + 256));
    if (!match) this.fail('Valeur attendue');
    this.index += match[0].length;
    return match[0];
  }

  private key(): string {
    this.skip();
    if (this.text[this.index] === '"') return this.string();
    const match = /^[A-Za-z0-9_.\-|]+/.exec(this.text.slice(this.index, this.index + 256));
    if (!match) this.fail('Clé attendue');
    this.index += match[0].length;
    return match[0];
  }

  value(depth: number): Kv3Value {
    if (depth > MAX_DEPTH) this.fail('Profondeur excessive');
    const char = this.peek();
    if (char === '{') return this.object(depth + 1);
    if (char === '[') return this.array(depth + 1);
    if (char === '"') return this.string();
    if (char === '#' && this.text[this.index + 1] === '[') {
      // Données binaires : conservées en hexadécimal.
      const end = this.text.indexOf(']', this.index);
      if (end === -1) this.fail('Données binaires non fermées');
      const value = this.text.slice(this.index + 2, end).replace(/\s+/g, '');
      this.index = end + 1;
      return value;
    }
    const word = this.word();
    if (word.endsWith(':') && this.text[this.index] === '"') {
      // Valeur typée (resource_name:"…", soundevent:"…") : la chaîne seule.
      return this.string();
    }
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(word)) return Number(word);
    return word;
  }

  private object(depth: number): Kv3Object {
    this.expect('{');
    const result: Kv3Object = Object.create(null) as Kv3Object;
    for (;;) {
      if (this.peek() === '}') {
        this.index += 1;
        return result;
      }
      if (this.peek() === undefined) this.fail('Objet non fermé');
      const key = this.key();
      this.expect('=');
      result[key] = this.value(depth);
      if (this.peek() === ',') this.index += 1;
    }
  }

  private array(depth: number): Kv3Value[] {
    this.expect('[');
    const result: Kv3Value[] = [];
    for (;;) {
      if (this.peek() === ']') {
        this.index += 1;
        return result;
      }
      if (this.peek() === undefined) this.fail('Tableau non fermé');
      result.push(this.value(depth));
      if (this.peek() === ',') this.index += 1;
    }
  }

  end(): void {
    if (this.peek() !== undefined) this.fail('Contenu inattendu après la valeur');
  }
}

/** Lit un document KV3 texte ; la racine doit être un objet. */
export function parseKv3(text: string): Kv3Object {
  if (text.length > MAX_LENGTH) throw new Kv3Error('Document trop volumineux');
  const reader = new Reader(text.replace(/^\uFEFF/, ''));
  const value = reader.value(0);
  reader.end();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Kv3Error('La racine doit être un objet');
  }
  return value;
}
