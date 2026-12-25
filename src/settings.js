// Switches that Noah sets on the admin page. Each is a row in `settings` with the value 'on' or 'off'.
export const isOn = async (env, name) =>
  (await env.DB.prepare('SELECT value FROM settings WHERE name = ?').bind(name).first('value')) === 'on';
