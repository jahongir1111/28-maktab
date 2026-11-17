import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, GraduationCap, KeyRound } from 'lucide-react';
import { Crest } from '../../components/Crest';
import { Async, Button, Empty, Field, PageHeader, errorText } from '../../components/ui';
import { ParentLinkRequest } from '../Requests';
import { WelcomeHero } from '../../components/WelcomeHero';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { initials } from '../../lib/format';
import { useChildren } from '../../lib/queries';
import { useToast } from '../../lib/toast';

export default function ParentHome() {
  const { user } = useAuth();
  const kids = useChildren();
  return (
    <>
      <PageHeader eyebrow="Ota-ona" title="Farzandlarim" subtitle="Farzandingizning baholari, davomati va vazifalarini kuzating." />
      <WelcomeHero
        name={user?.fullName}
        text={
          kids.data && kids.data.length > 0 ? 'Farzandingiz kartasini bosing — jadval, vazifa, baho va davomat bir joyda.' : 'Boshlash uchun maktab bergan bog‘lash kodini pastdagi maydonga kiriting.'
        }
        chips={kids.data ? [{ icon: <GraduationCap size={15} />, text: `${kids.data.length} ta farzand bog‘langan` }] : []}
        art={<Crest size={118} />}
      />
      <div className="enter enter-1">
        <Async q={kids}>
          {(items) =>
            items.length === 0 ? (
              <section className="card">
                <Empty icon={<GraduationCap size={26} />} title="Hali farzand bog‘lanmagan" text="Maktab ma’muriyatidan farzandingiz uchun bog‘lash kodini oling va quyida kiriting." />
              </section>
            ) : (
              <div className="grid-auto">
                {items.map((c) => (
                  <Link key={c.id} to={`/app/child/${c.id}`} className="card card-lift row" style={{ textDecoration: 'none', color: 'inherit', flexWrap: 'nowrap' }}>
                    <span className="avatar" aria-hidden>
                      {initials(c.fullName)}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block' }}>{c.fullName}</strong>
                      <span className="small muted">{c.className ? `${c.className} sinf` : 'Sinf belgilanmagan'}</span>
                    </div>
                    <ArrowRight size={18} aria-hidden />
                  </Link>
                ))}
              </div>
            )
          }
        </Async>
      </div>
      <LinkChild />
      <ParentLinkRequest />
    </>
  );
}

function LinkChild() {
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState('');
  const m = useMutation({
    mutationFn: () => api.post('/api/parent/link', { code: code.trim() }),
    onSuccess: (d) => {
      setCode('');
      void qc.invalidateQueries({ queryKey: ['children'] });
      void qc.invalidateQueries({ queryKey: ['announcements'] });
      toast(`${d.child.fullName} bog‘landi`);
    },
  });
  const submit = (e) => {
    e.preventDefault();
    if (code.trim().length >= 8) m.mutate();
  };
  return (
    <section className="card enter enter-2" style={{ maxWidth: 640 }}>
      <div className="card-head">
        <h2>Farzandni bog‘lash</h2>
      </div>
      <form className="form-grid" onSubmit={submit}>
        {m.error && (
          <div className="alert alert-error" role="alert">
            {errorText(m.error)}
          </div>
        )}
        <Field label="Bog‘lash kodi" htmlFor="pl-code" hint="Kodni maktab ma’muriyati beradi (masalan: K7QM-2XRP-H4TN). Bir martalik.">
          <input
            id="pl-code"
            className="input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={30}
            style={{ fontFamily: 'ui-monospace, Menlo, monospace', letterSpacing: '0.06em' }}
          />
        </Field>
        <div>
          <Button type="submit" variant="gold" icon={<KeyRound size={16} />} loading={m.isPending} disabled={code.trim().length < 8}>
            Bog‘lash
          </Button>
        </div>
      </form>
    </section>
  );
}
