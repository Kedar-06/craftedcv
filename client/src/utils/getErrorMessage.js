// Reads the API's error shape { error: { code, message } }; falls back to the Axios/network message.
export const getErrorMessage = (error) =>
  error?.response?.data?.error?.message || error?.message || "Something went wrong";
