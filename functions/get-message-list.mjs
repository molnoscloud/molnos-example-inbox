import { config } from './config.mjs';
import { getCaller } from './lib.mjs';

/**
 * @description List the caller's inbox — only messages addressed to them.
 *
 * The caller's email is resolved server-side from the token forwarded in
 * the `x-user-token` header (see lib.mjs), so clients cannot read other
 * people's messages by passing a different email.
 */
export default async function handler(request, context) {
  const { databases } = context.bindings;

  const caller = await getCaller(request.headers);
  if (!caller) {
    return { statusCode: 401, body: { error: 'Unauthorized' } };
  }

  const userEmail = caller.metadata.email;

  // databases.get without a key returns an array of [key, value] pairs
  let rows;
  try {
    rows = await databases.get(config.tableName);
  } catch (error) {
    console.error('Failed to list messages:', error?.message ?? error);
    return { statusCode: 500, body: { error: 'Failed to list messages' } };
  }

  const messages = (Array.isArray(rows) ? rows : [])
    .map(([_key, value]) => value)
    .filter((message) => message && message.to === userEmail);

  return messages;
}
