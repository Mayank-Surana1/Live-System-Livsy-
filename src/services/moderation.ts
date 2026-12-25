// Server-side abusive & profane language screening with normalization
// for common obfuscations (leetspeak, spacing, punctuation, repeated letters).

const BLOCKED_TERMS = [
  'fuck',
  'fucker',
  'fucking',
  'motherfucker',
  'shit',
  'bullshit',
  'bitch',
  'asshole',
  'bastard',
  'dickhead',
  'cunt',
  'slut',
  'whore',
  'retard',
  'retarded',
  'nigger',
  'nigga',
  'faggot',
  'dumbass',
  'jackass',
  'idiot',
  'moron',
  'loser',
  'stfu',
  'gtfo',
  'kys',
  'kill yourself',
  'go die',
  'shut up',
  'piece of shit',
  'son of a bitch',
  'i hate you',
  'useless teacher',
  'stupid teacher',
  'stupid host',
  'madarchod',
  'behenchod',
  'bhenchod',
  'chutiya',
  'harami',
  'kamina',
  'gandu',
  'randi',
  'saala',
  'bc',
  'mc',
];

// Single-word short abbreviations must match exact word boundaries strictly
const STRICT_SHORT_TERMS = new Set(['bc', 'mc', 'kys', 'stfu', 'gtfo']);

function stripInvisibleAndFoldUnicode(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
}

function normalizeText(input: string): string {
  return stripInvisibleAndFoldUnicode(input)
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/4/g, 'a')
    .replace(/3/g, 'e')
    .replace(/1/g, 'i')
    .replace(/!/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/[*_.\-/\\|]+/g, ' ')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseSpacedLetters(input: string): string {
  return stripInvisibleAndFoldUnicode(input)
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[^a-z\s]/g, '')
    .replace(/\b([a-z])\s+(?=[a-z]\b)/g, '$1');
}

export interface ModerationCheckResult {
  flagged: boolean;
  reason: string | null;
  matchedTerms: string[];
}

function matchesMaskedToken(rawText: string, term: string): boolean {
  if (term.length < 4 || term.includes(' ') || STRICT_SHORT_TERMS.has(term)) {
    return false;
  }
  const tokens = stripInvisibleAndFoldUnicode(rawText)
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/4/g, 'a')
    .replace(/3/g, 'e')
    .replace(/1/g, 'i')
    .replace(/!/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .match(/[a-z*#_]+/g);

  if (!tokens) return false;

  for (const token of tokens) {
    if (!/[*#_]/.test(token)) continue;
    if (token.length !== term.length) continue;
    let matches = true;
    let maskCount = 0;
    let letterMatchCount = 0;
    for (let i = 0; i < term.length; i++) {
      const ch = token[i];
      if (ch === '*' || ch === '#' || ch === '_') {
        maskCount++;
      } else if (ch === term[i]) {
        letterMatchCount++;
      } else {
        matches = false;
        break;
      }
    }
    if (matches && maskCount >= 1 && maskCount <= 2 && letterMatchCount >= 2) {
      return true;
    }
  }
  return false;
}

export function checkAbusiveLanguage(text: string): ModerationCheckResult {
  const normalized = normalizeText(text);
  const collapsed = collapseSpacedLetters(text);
  const matched = new Set<string>();

  for (const term of BLOCKED_TERMS) {
    if (term.includes(' ')) {
      if (normalized.includes(term) || collapsed.includes(term)) {
        matched.add(term);
      }
      continue;
    }

    if (STRICT_SHORT_TERMS.has(term)) {
      const re = new RegExp(`\\b${term}\\b`, 'i');
      if (re.test(text.toLowerCase()) || re.test(normalized)) {
        matched.add(term);
      }
      continue;
    }

    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}[a-z]*\\b`, 'i');
    if (re.test(normalized) || re.test(collapsed) || matchesMaskedToken(text, term)) {
      matched.add(term);
    }
  }

  if (matched.size > 0) {
    return {
      flagged: true,
      reason: 'Abusive or inappropriate language detected',
      matchedTerms: Array.from(matched),
    };
  }

  return {
    flagged: false,
    reason: null,
    matchedTerms: [],
  };
}
