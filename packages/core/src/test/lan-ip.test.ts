import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * `npm run telefon` / `npm run hammasi` print this computer's address for the phone. On Windows a VirtualBox
 * host-only adapter is often called just «Ethernet 2» (address 192.168.56.1): it must not be the one shown,
 * because a phone in the Wi-Fi cannot reach it. Shapes follow os.networkInterfaces().
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
type Iface = { address: string; family: string | number; internal: boolean; mac: string };
const v4 = (address: string, mac: string, internal = false): Iface => ({ address, family: 'IPv4', internal, mac });

async function pick(interfaces: Record<string, Iface[]>): Promise<string[]> {
  const mod = (await import(pathToFileURL(join(ROOT, 'scripts/lib/common.mjs')).href)) as { pickLanIps: (i: Record<string, Iface[]>) => string[] };
  return mod.pickLanIps(interfaces);
}

describe('the phone address (pickLanIps)', () => {
  it('a VirtualBox adapter named «Ethernet 2» is skipped; the Wi-Fi address is shown', async () => {
    const list = await pick({
      'Ethernet 2': [v4('192.168.56.1', '0a:00:27:00:00:0f')],
      'Wi-Fi': [v4('192.168.1.23', '3c:22:fb:12:34:56')],
      'Loopback Pseudo-Interface 1': [v4('127.0.0.1', '00:00:00:00:00:00', true)],
    });
    expect(list).toEqual(['192.168.1.23']);
  });

  it('Hyper-V / WSL, VMware and Docker adapters are skipped by name or hardware address', async () => {
    const list = await pick({
      'vEthernet (WSL)': [v4('172.24.80.1', '00:15:5d:aa:bb:cc')],
      'VMware Network Adapter VMnet8': [v4('192.168.137.1', '00:50:56:c0:00:08')],
      Ethernet: [v4('10.0.0.15', 'd8:bb:c1:01:02:03')],
      docker0: [v4('172.17.0.1', '02:42:ac:11:00:01')],
    });
    expect(list).toEqual(['10.0.0.15']);
  });

  it('Wi-Fi comes before a wired adapter; Russian Windows names count too; .1 addresses go last', async () => {
    const list = await pick({
      'Подключение по локальной сети': [v4('192.168.0.1', 'aa:bb:cc:00:00:01')],
      'Беспроводная сеть': [v4('192.168.0.105', 'aa:bb:cc:00:00:02')],
    });
    expect(list).toEqual(['192.168.0.105', '192.168.0.1']);
  });

  it('an unknown adapter in VirtualBox’s default network is kept but tried last; link-local is dropped', async () => {
    const list = await pick({
      'Ethernet 3': [v4('192.168.56.10', 'aa:aa:aa:aa:aa:aa'), v4('169.254.10.20', 'aa:aa:aa:aa:aa:aa')],
      Ethernet: [v4('192.168.8.100', 'bb:bb:bb:bb:bb:bb')],
    });
    expect(list).toEqual(['192.168.8.100', '192.168.56.10']);
  });

  it('nothing usable → empty (the script says the computer is not in a network)', async () => {
    expect(await pick({ 'Loopback Pseudo-Interface 1': [v4('127.0.0.1', '00:00:00:00:00:00', true)] })).toEqual([]);
  });
});
