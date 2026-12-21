// No SDK, persisted session, credentials, or network transport in this profile.
export function createClient() {
  const blocked = () => { throw new Error('Службу вимкнено для репетиції'); };
  return Object.freeze({
    auth: {
      async getUser() {
        document.documentElement.dataset.session = 'local-anonymous';
        return { data: { user: null }, error: null };
      },
      async getSession() { return { data: { session: null }, error: null }; },
      signInWithPassword: blocked, signInWithOtp: blocked, signUp: blocked, verifyOtp: blocked,
    },
    functions: { invoke: blocked },
    storage: { from: blocked },
    rpc: blocked, from: blocked, channel: blocked,
  });
}
