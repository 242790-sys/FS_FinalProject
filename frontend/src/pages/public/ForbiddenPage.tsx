import { ShieldAlert } from 'lucide-react';
import { ButtonLink } from '../../components/ui/Button';

export function ForbiddenPage() {
  return (
    <div className="page">
      <title>No access · Sonder</title>
      <div className="page-header">
        <div>
          <h1>
            <ShieldAlert size={24} aria-hidden="true" className="title-icon" />
            You don't have access to this page
          </h1>
          <p>Your account role doesn't include this screen. Ask an admin if you think it should.</p>
        </div>
      </div>
      <ButtonLink to="/" variant="primary">
        Go to Home
      </ButtonLink>
    </div>
  );
}
