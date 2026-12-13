// Strips credentials from any MongoDB URI before it reaches the logs.
const redact = (text) => String(text).replace(/(mongodb(?:\+srv)?:\/\/)[^\s/]*@/gi, '$1***@');
export const logger = {
  info: (message) => console.log(redact(message)),
  error: (message, error) => console.error(redact(error ? `${message}: ${error.name}: ${error.message}` : message)),
};
