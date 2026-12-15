const DANGEROUS_PATTERNS = [
  /<\s*script\b/i,
  /<\s*\/\s*script\s*>/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*svg\b/i,
  /<\s*style\b/i,
  /<\s*link\b/i,
  /<\s*meta\b/i,
  /<\s*img\b[^>]*\bon\w+\s*=/i,
  /\bon(?:load|error|click|mouseover|focus|blur|submit|input|change|keydown|keyup)\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /expression\s*\(/i,
];

function containsDangerousScript(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.replace(/[\u0000-\u001F\u007F]/g, '');
  if (DANGEROUS_PATTERNS.some((re) => re.test(normalized))) {
    return true;
  }
  // Também bloqueia tags HTML explícitas em campos de texto/comentários
  if (/<\s*[a-z!/][^>]*>/i.test(normalized)) {
    return true;
  }
  return false;
}

function cleanPlainText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

module.exports = {
  containsDangerousScript,
  cleanPlainText,
};
