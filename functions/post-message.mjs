import { randomUUID } from 'node:crypto';

import { config } from './config.mjs';
import { getCaller } from './lib.mjs';

/**
 * @description Post a message to another user's inbox.
 *
 * - The sender (`from`) is the caller's verified identity — clients cannot
 *   spoof each other.
 * - The message is validated against the `inbox-message` schema in the
 *   Schema Registry before it is stored.
 */
export default async function handler(request, context) {
  const { databases, schemas } = context.bindings;
  const { body } = request;

  const caller = await getCaller(request.headers);
  if (!caller) {
    return { statusCode: 401, body: { error: 'Unauthorized' } };
  }

  const from = caller.metadata.email;
  const { to, subject, body: messageBody, images } = body ?? {};

  if (!to)
    return {
      statusCode: 400,
      body: { error: "Missing 'to' property in body" }
    };
  if (!subject)
    return {
      statusCode: 400,
      body: { error: "Missing 'subject' property in body" }
    };
  if (!messageBody)
    return {
      statusCode: 400,
      body: { error: "Missing 'body' property in body" }
    };

  const message = {
    id: randomUUID(),
    from,
    to,
    subject,
    body: messageBody,
    // Passed through raw: the schema gate (not silent coercion) decides
    // what is storable. `images` must be an array per `inbox-message`.
    images: images ?? [],
    date: new Date().toISOString()
  };

  // Validate against the Schema Registry before storing — this is the
  // contract every message must satisfy. On one-process installs and the
  // Mikro lane this is a synchronous in-process call; on the Node lane's
  // default child-process install the binding bridges to an async snapshot
  // client — `await` covers both.
  let check;
  try {
    check = await schemas.validate(message, 'inbox-message');
  } catch (error) {
    console.error('Schema validation failed to run:', error?.message ?? error);
    return { statusCode: 500, body: { error: 'Failed to validate message' } };
  }
  if (!check?.valid) {
    return {
      statusCode: 400,
      body: {
        error: 'Message failed schema validation',
        details: check?.errors
      }
    };
  }

  try {
    await databases.write(config.tableName, message.id, message);
  } catch (error) {
    console.error('Failed to store message:', error?.message ?? error);
    return { statusCode: 500, body: { error: 'Failed to store message' } };
  }

  console.log(`Message "${message.id}" was posted by ${from}`);

  return {
    statusCode: 200,
    body: { message: 'Message posted', id: message.id }
  };
}
