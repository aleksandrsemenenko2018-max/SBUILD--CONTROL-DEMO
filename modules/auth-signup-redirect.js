const loopback = new Set(['localhost','127.0.0.1','[::1]']);

// No user-controlled return URL is accepted. Preserve the installation's directory only.
export function signupConfirmationUrl(currentPage) {
  let current;
  try { current=new URL(currentPage); } catch { return null; }
  if (current.username || current.password ||
      (current.protocol!=='https:' && !(current.protocol==='http:' && loopback.has(current.hostname)))) return null;
  const result=new URL('./app.html',current);
  return result.origin===current.origin ? result.href : null;
}
