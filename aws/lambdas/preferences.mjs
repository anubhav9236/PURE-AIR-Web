import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true }
});
const sns = new SNSClient({});

const TABLE = process.env.DYNAMODB_PREFS_TABLE || '';
const TOPIC_ARN = process.env.SNS_TOPIC_ARN || '';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body)
  };
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || 'GET';
  const rawPath = event?.rawPath || '';

  try {
    if (rawPath.endsWith('/preferences')) {
      if (!TABLE) return json(500, { ok: false, error: 'DYNAMODB_PREFS_TABLE is not configured.' });

      if (method === 'GET') {
        const subscriberId = String(
          event?.queryStringParameters?.subscriberId || 'default-family'
        ).slice(0, 80);
        const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { subscriberId } }));
        return json(200, { ok: true, preferences: out.Item?.preferences || null });
      }

      if (method === 'POST') {
        const body = JSON.parse(event?.body || '{}');
        const subscriberId = String(body?.subscriberId || 'default-family').slice(0, 80);
        await ddb.send(
          new PutCommand({
            TableName: TABLE,
            Item: {
              subscriberId,
              preferences: body?.preferences || {},
              updatedAt: new Date().toISOString()
            }
          })
        );
        return json(200, { ok: true, subscriberId });
      }
    }

    if (rawPath.endsWith('/alerts') && method === 'POST') {
      const body = JSON.parse(event?.body || '{}');
      const subscriberId = String(body?.subscriberId || 'default-family').slice(0, 80);
      const signature = String(body?.signature || '').slice(0, 120);
      const cooldownMinutes = Math.max(15, Number(body?.cooldownMinutes) || 120);

      if (TABLE && signature) {
        const existing = await ddb.send(
          new GetCommand({ TableName: TABLE, Key: { subscriberId } })
        );
        const lastSig = existing.Item?.lastAlertSignature;
        const lastAt = existing.Item?.lastNotifiedAt
          ? Date.parse(existing.Item.lastNotifiedAt)
          : NaN;
        if (
          lastSig === signature &&
          Number.isFinite(lastAt) &&
          Date.now() - lastAt < cooldownMinutes * 60_000
        ) {
          return json(200, {
            ok: true,
            dispatched: false,
            message: 'Duplicate alert suppressed inside server cooldown window.'
          });
        }
      }

      if (!TOPIC_ARN) {
        return json(500, {
          ok: false,
          dispatched: false,
          error: 'SNS_TOPIC_ARN is not configured.'
        });
      }

      await sns.send(
        new PublishCommand({
          TopicArn: TOPIC_ARN,
          Subject: `PureAir Winter Alert: ${String(body?.cityName || 'City')}`.slice(0, 100),
          Message: String(body?.message || 'Air quality or fog threshold exceeded.')
        })
      );

      if (TABLE && signature) {
        await ddb.send(
          new PutCommand({
            TableName: TABLE,
            Item: {
              subscriberId,
              lastAlertSignature: signature,
              lastNotifiedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }
          })
        );
      }

      return json(200, {
        ok: true,
        dispatched: true,
        message: 'Winter safety notification published via Amazon SNS.'
      });
    }

    return json(405, { ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    console.error('Preferences/Alert Lambda error:', err?.name || 'Error');
    return json(500, { ok: false, error: 'Failed to process preference or alert request.' });
  }
};
