const CONSTANTS = require("./constants");

function invalidTemplateRequest(message) {
  const error = new Error(message);
  error.status = CONSTANTS.HTTP_STATUS.BAD_REQUEST;
  return error;
}

function resolveTemplateOptions(options = {}) {
  const templateName = options.templateName === undefined
    ? "mata_rani_new_collections"
    : options.templateName;

  if (!["mata_rani_new_collections", "laddu_gopal_dress"].includes(templateName)) {
    throw invalidTemplateRequest("templateName must be mata_rani_new_collections or laddu_gopal_dress");
  }

  const imageUrl = options.imageUrl === undefined
    ? templateName === "laddu_gopal_dress"
      ? process.env.LADDU_GOPAL_IMAGE_URL || CONSTANTS.WHATSAPP.LADDU_GOPAL_IMAGE_URL
      : process.env.MATA_RANI_IMAGE_URL || CONSTANTS.WHATSAPP.DEFAULT_IMAGE_URL
    : options.imageUrl;

  let url;
  try {
    url = typeof imageUrl === "string" ? new URL(imageUrl) : null;
  } catch {
    throw invalidTemplateRequest("imageUrl must be a valid HTTPS URL");
  }
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw invalidTemplateRequest("imageUrl must be a valid HTTPS URL without credentials");
  }

  return { templateName, imageUrl };
}

function prepareTemplateContacts(contacts, options = {}) {
  const defaults = resolveTemplateOptions(options);
  return contacts.map(contact => {
    const data = typeof contact === "string" ? { phone: contact } : contact;
    if (!data || typeof data !== "object" || Array.isArray(data) || !data.phone) {
      throw invalidTemplateRequest("Each contact must be a phone string or an object with phone");
    }
    const bodyParams = data.bodyParams === undefined ? [] : data.bodyParams;
    if (!Array.isArray(bodyParams)) {
      throw invalidTemplateRequest("bodyParams must be an array");
    }
    const templateOptions = resolveTemplateOptions({
      templateName: data.templateName === undefined ? defaults.templateName : data.templateName,
      imageUrl: data.imageUrl === undefined
        ? data.templateName === undefined || data.templateName === defaults.templateName
          ? defaults.imageUrl
          : undefined
        : data.imageUrl
    });
    return { phone: data.phone, bodyParams, ...templateOptions };
  });
}

module.exports = { resolveTemplateOptions, prepareTemplateContacts, invalidTemplateRequest };
