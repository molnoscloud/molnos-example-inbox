import { config } from './config.mjs';
import { getCaller } from './lib.mjs';

/**
 * @description Fetch a single message. The caller must be the sender or the
 * recipient — anyone else gets a 404 (we do not reveal message existence).
 *
 * Note on not-found semantics: the databases service answers a missing key
 * with `404` and the binding client throws (it only passes through a
 * successful response), so a missing message surfaces here as a thrown
 * error whose message contains the status code.
 */
export default async function handler(request, context) {
  const { databases } = context.bindings;
  const { body } = request;

  const caller = await getCaller(request.headers);
  if (!caller) {
    return { statusCode: 401, body: { error: 'Unauthorized' } };
  }

  const userEmail = caller.metadata.email;

  const id = body?.id;
  if (!id || typeof id !== 'string') {
    return { statusCode: 400, body: { error: "Missing 'id' in request body" } };
  }

  let message;
  try {
    message = await databases.get(config.tableName, id);
  } catch (error) {
    // A missing key is a 404 from the databases service; the binding client
    // throws on any non-2xx. Treat "not found" as a plain 404, keep anything
    // else as a real failure.
    const text = error?.message ?? '';
    if (/\b404\b/.test(text)) {
      return { statusCode: 404, body: { error: 'Message not found' } };
    }
    console.error('Failed to read message:', text);
    return { statusCode: 500, body: { error: 'Failed to read message' } };
  }

  if (!message) {
    return { statusCode: 404, body: { error: 'Message not found' } };
  }

  if (message.to !== userEmail && message.from !== userEmail) {
    return { statusCode: 404, body: { error: 'Message not found' } };
  }

  return { statusCode: 200, body: message };
}
