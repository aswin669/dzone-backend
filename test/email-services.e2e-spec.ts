import { BrevoEmailService, parseSender } from '../src/services/BrevoEmailService';

describe('Brevo email service', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });
  const mailer = new BrevoEmailService({ apiKey: 'key-1', from: 'D-Zone <shop@example.com>' });
  const mail = { to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };

  it('reads the sender with and without a name', () => {
    expect(parseSender('D-Zone <shop@example.com>')).toEqual({ name: 'D-Zone', email: 'shop@example.com' });
    expect(parseSender('"D-Zone" <shop@example.com>')).toEqual({ name: 'D-Zone', email: 'shop@example.com' });
    expect(parseSender('<shop@example.com>')).toEqual({ email: 'shop@example.com' });
    expect(parseSender(' shop@example.com ')).toEqual({ email: 'shop@example.com' });
  });

  it('posts the email with the API key', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response('{"messageId":"1"}', { status: 201 }));
    global.fetch = fetchMock;
    await mailer.sendMail(mail);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers['api-key']).toBe('key-1');
    expect(JSON.parse(init.body)).toEqual({
      sender: { name: 'D-Zone', email: 'shop@example.com' },
      to: [{ email: 'a@example.com' }],
      subject: 'Hi',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
    });
  });

  it('throws with the reason when the email is refused, without the key', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(new Response('{"message":"Key not found"}', { status: 401 }));
    await expect(mailer.sendMail(mail)).rejects.toThrow('Brevo refused the email (401): Key not found');
  });
});
