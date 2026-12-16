import { handleTelegramNotifications } from './handler.mjs';

Deno.serve((request) => handleTelegramNotifications(request, {
  enabled: Deno.env.get('SBUILD_TELEGRAM_NOTIFICATIONS_ENABLED') === 'true',
  workerSecret: Deno.env.get('SBUILD_TELEGRAM_NOTIFICATION_WORKER_SECRET'),
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  customerCabinetUrl: Deno.env.get('SBUILD_CUSTOMER_CABINET_URL'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  botToken: Deno.env.get('TELEGRAM_BOT_TOKEN'),
}));
