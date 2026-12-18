import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true }
});

const TABLE = process.env.DYNAMODB_HISTORY_TABLE || '';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body)
  };
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || 'GET';
  if (!TABLE) return json(500, { ok: false, error: 'DYNAMODB_HISTORY_TABLE is not configured.' });

  try {
    if (method === 'GET') {
      const cityId = String(event?.queryStringParameters?.cityId || 'delhi').slice(0, 40);
      const result = await ddb.send(
        new QueryCommand({
          TableName: TABLE,
          KeyConditionExpression: 'cityId = :cid',
          ExpressionAttributeValues: { ':cid': cityId },
          ScanIndexForward: false,
          Limit: 24
        })
      );
      return json(200, { ok: true, items: result.Items || [] });
    }

    if (method === 'POST') {
      const payload = JSON.parse(event?.body || '{}');
      if (!payload?.cityId) return json(400, { ok: false, error: 'cityId is required.' });
      const observedAt = String(payload.observedAt || new Date().toISOString());
      const expiresAt = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
      await ddb.send(
        new PutCommand({
          TableName: TABLE,
          Item: {
            cityId: String(payload.cityId).slice(0, 40),
            observedAt,
            aqi: Number(payload.aqi) || 0,
            pm25: Number(payload.pm25) || 0,
            pm10: Number(payload.pm10) || 0,
            temp: payload.temp ?? null,
            humidity: payload.humidity ?? null,
            visibilityMeters: payload.visibilityMeters ?? null,
            provider: String(payload.provider || 'Open-Meteo').slice(0, 60),
            expiresAt
          }
        })
      );
      return json(200, { ok: true, stored: true, observedAt });
    }

    return json(405, { ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    console.error('Telemetry Lambda error:', err?.name || 'Error');
    return json(500, { ok: false, error: 'Failed to process winter telemetry.' });
  }
};
