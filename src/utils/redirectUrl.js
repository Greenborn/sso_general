/**
 * Añade parámetros codificados al final de la URL de redirección de la app.
 * No usa URL.searchParams a propósito: en "https://app/#/login" movería los
 * parámetros antes del "#" y las apps cliente los esperan dentro del fragmento.
 */
const buildRedirectUrl = (redirectUrl, params) => {
  const query = Object.entries(params)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join('&');

  if (!query) {
    return redirectUrl;
  }

  const separator = redirectUrl.includes('?') ? '&' : '?';
  return `${redirectUrl}${separator}${query}`;
};

module.exports = {
  buildRedirectUrl
};
