import { TermiiSmsProvider } from './termii-sms.provider';

describe('TermiiSmsProvider', () => {
  const config = { apiKey: 'TLsecretkey', baseUrl: 'https://v3.api.termii.com/', senderId: 'Hajjly' };

  it('sends OTPs on the DND route in international format without +', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ message_id: '9122821270554876574', message: 'Successfully Sent' }), { status: 200 }));
    const provider = new TermiiSmsProvider(config, fetchMock);

    const result = await provider.send({ to: '+2348031234567', body: 'Your Hajjly code is 123456.', kind: 'OTP' });

    expect(result.providerRef).toBe('9122821270554876574');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://v3.api.termii.com/api/sms/send');
    expect(JSON.parse(init.body)).toEqual({
      api_key: 'TLsecretkey',
      to: '2348031234567',
      from: 'Hajjly',
      sms: 'Your Hajjly code is 123456.',
      type: 'plain',
      channel: 'dnd',
    });
  });

  it('uses the generic route for transactional messages', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ message_id: '1' }), { status: 200 }));
    await new TermiiSmsProvider(config, fetchMock).send({ to: '+2348031234567', body: 'Payment received', kind: 'TRANSACTIONAL' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).channel).toBe('generic');
  });

  it('throws without leaking the API key when Termii rejects the message', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(JSON.stringify({ code: '400', message: 'Sender ID not active' }), { status: 400 }));
    const error = await new TermiiSmsProvider(config, fetchMock).send({ to: '+2348031234567', body: 'x', kind: 'OTP' }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('Sender ID not active');
    expect((error as Error).message).not.toContain('TLsecretkey');
  });
});
