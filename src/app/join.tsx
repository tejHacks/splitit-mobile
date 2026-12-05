import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import { Button, Field, Notice, Screen, SheetHeader, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

const CODE = /SP-?([2-9A-HJ-NP-Z]{6})/i;

export default function Join() {
  const c = usePalette();
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(params.code ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const handled = useRef(false);

  const find = useCallback(async (raw: string) => {
    setBusy(true);
    setError(null);
    try {
      const b = await api.basketByCode(raw);
      router.dismiss();
      router.push(`/basket/${b.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      handled.current = false;
    }
  }, []);

  useEffect(() => {
    if (params.code) void find(params.code);
  }, [params.code, find]);

  async function startScan() {
    if (!permission?.granted && !(await requestPermission()).granted) {
      setError('Allow camera access in Settings to scan, or type the code instead.');
      return;
    }
    setScanning(true);
  }

  const valid = CODE.test(code);
  return (
    <Screen footer={<Button title="Find basket" loading={busy} disabled={!valid} onPress={() => void find(code)} />}>
      <SheetHeader title="Join a basket" onClose={() => router.back()} />
      <Txt v="title" style={{ marginTop: 24 }}>Got a code?</Txt>
      <Txt v="small" style={{ marginTop: 6 }}>The organizer can send it on WhatsApp, or show you the QR code on their phone.</Txt>
      <Field
        label="Basket code"
        big
        value={code}
        onChangeText={(t) => setCode(t.toUpperCase())}
        placeholder="SP-7K3QHM"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={10}
        style={{ letterSpacing: 2 }}
        onSubmitEditing={() => valid && void find(code)}
      />
      {error ? <Notice>{error}</Notice> : null}

      {scanning ? (
        <View style={{ marginTop: 26, borderRadius: 18, overflow: 'hidden', aspectRatio: 1, backgroundColor: c.ink }}>
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              const m = CODE.exec(data);
              if (!m || handled.current) return;
              handled.current = true;
              setScanning(false);
              setCode(`SP-${m[1]!.toUpperCase()}`);
              void find(m[1]!);
            }}
          />
        </View>
      ) : (
        <Button title="Scan a QR code instead" kind="plain" onPress={startScan} style={{ marginTop: 18, alignSelf: 'flex-start', paddingHorizontal: 0 }} />
      )}
    </Screen>
  );
}
