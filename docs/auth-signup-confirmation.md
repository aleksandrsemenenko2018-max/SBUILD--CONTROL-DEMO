# Email registration confirmation (№342 and №344)

The supported browser entry pages send the same-origin installed app URL for both registration and resend. Input query strings and hash fragments are never forwarded. The private preview's exact HTTPS app route must still be present in its authorized Supabase redirect list. Keep the approved native verification template compatible with the Supabase confirmation link; do not simply change a production default or disable confirmation. Links cannot be counted as live acceptance based on a mocked request.

Public interface reference: [signUp](https://supabase.com/docs/reference/javascript/auth-signup), [resend](https://supabase.com/docs/reference/javascript/auth-resend), [redirect URL allowlist](https://supabase.com/docs/guides/auth/redirect-urls).

Before accepting the private flow, use an authorized isolated test-mail capture (no real contact), open the confirmation URL once, validate access boundaries in the application, and distinguish email verification from a manager's approval of project access. No hosted Auth settings or delivery are changed by this candidate.
