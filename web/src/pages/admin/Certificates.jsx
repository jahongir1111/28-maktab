import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, XCircle } from 'lucide-react';
import { CertificateCard } from '../../components/Certificates';
import { Async, Button, Empty, Field, Modal, PageHeader, Tabs, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';

export default function AdminCertificates() {
  const [status, setStatus] = useState('pending');
  const [rejecting, setRejecting] = useState(null);
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['admin-certificates', status], queryFn: () => api.get(`/api/admin/certificates?status=${status}`).then((r) => r.items) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-certificates'] });
    void qc.invalidateQueries({ queryKey: ['admin-stats'] });
  };
  const verify = useMutation({
    mutationFn: (id) => api.post(`/api/admin/certificates/${id}/review`, { status: 'verified' }),
    onSuccess: () => {
      refresh();
      toast('Tasdiqlandi — egasiga xabar yuborildi');
    },
    onError: (e) => toast(errorText(e), 'error'),
  });
  return (
    <>
      <PageHeader eyebrow="Ma’muriyat" title="Sertifikatlar" subtitle="O‘quvchi va o‘qituvchilar yuklagan sertifikatlarni tekshiring. Natija egasiga (o‘quvchi bo‘lsa, ota-onasiga ham) yuboriladi." />
      <Tabs
        label="Holat"
        value={status}
        onChange={setStatus}
        items={[
          { value: 'pending', label: 'Tekshiruvda' },
          { value: 'verified', label: 'Tasdiqlangan' },
          { value: 'rejected', label: 'Rad etilgan' },
        ]}
      />
      <section className="card enter" key={status}>
        <Async q={q}>
          {(items) =>
            items.length === 0 ? (
              <Empty icon={<Award size={26} />} title={status === 'pending' ? 'Tekshiruvni kutayotgan sertifikatlar yo‘q' : 'Ro‘yxat bo‘sh'} />
            ) : (
              <div className="cert-grid">
                {items.map((c) => (
                  <CertificateCard
                    key={c.id}
                    c={c}
                    showOwner
                    actions={
                      status === 'pending' ? (
                        <>
                          <Button size="sm" variant="primary" icon={<CheckCircle2 size={15} />} loading={verify.isPending && verify.variables === c.id} onClick={() => verify.mutate(c.id)}>
                            Tasdiqlash
                          </Button>
                          <Button size="sm" variant="danger" icon={<XCircle size={15} />} onClick={() => setRejecting(c)}>
                            Rad etish
                          </Button>
                        </>
                      ) : undefined
                    }
                  />
                ))}
              </div>
            )
          }
        </Async>
      </section>
      {rejecting && <RejectModal c={rejecting} onClose={() => setRejecting(null)} onDone={refresh} />}
    </>
  );
}

function RejectModal({ c, onClose, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => api.post(`/api/admin/certificates/${c.id}/review`, { status: 'rejected', note: note.trim() }),
    onSuccess: () => {
      onDone();
      toast('Rad etildi — sabab egasiga yuborildi');
      onClose();
    },
  });
  return (
    <Modal
      title={`Rad etish: ${c.title}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bekor qilish</Button>
          <Button variant="danger" loading={m.isPending} disabled={note.trim().length < 3} onClick={() => m.mutate()}>
            Rad etish
          </Button>
        </>
      }
    >
      {m.error && (
        <div className="alert alert-error" role="alert">
          {errorText(m.error)}
        </div>
      )}
      <Field label="Sabab (egasiga ko‘rinadi)" htmlFor="rj-note">
        <textarea id="rj-note" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Masalan: rasm aniq emas, asl nusxasini yuklang" />
      </Field>
    </Modal>
  );
}
