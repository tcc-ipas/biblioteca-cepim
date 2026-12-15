const { containsDangerousScript } = require('../utils/sanitize');

function validateNoScripts(obj, pathPrefix = '') {
  if (typeof obj === 'string') {
    if (containsDangerousScript(obj)) {
      return `O campo ${pathPrefix || 'enviado'} contém scripts ou HTML não permitido.`;
    }
    return null;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i += 1) {
      const err = validateNoScripts(obj[i], `${pathPrefix}[${i}]`);
      if (err) return err;
    }
  } else if (obj && typeof obj === 'object') {
    for (const [key, val] of Object.entries(obj)) {
      const err = validateNoScripts(val, pathPrefix ? `${pathPrefix}.${key}` : key);
      if (err) return err;
    }
  }
  return null;
}

function validateBody(schema) {
  return (req, res, next) => {
    const scriptError = validateNoScripts(req.body);
    if (scriptError) {
      return res.status(400).json({ erro: scriptError });
    }

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return res.status(400).json({
        erro: firstIssue ? firstIssue.message : 'Dados do formulário inválidos.',
      });
    }

    req.validatedBody = parsed.data;
    return next();
  };
}

module.exports = {
  validateBody,
};
