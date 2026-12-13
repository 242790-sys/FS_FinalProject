import { useState, type FormEvent } from 'react';
import { getErrorMessage, getFieldErrors, getStatus } from '../../api/errors';
import { changePassword, updateProfile } from '../../api/users';
import { Button } from '../../components/ui/Button';
import { FormError, Input, TextArea } from '../../components/ui/Field';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import { formatDate } from '../../lib/format';
import { PASSWORD_HINT, passwordProblem } from '../../lib/validation';
import { ROLE_LABELS, type UserDto } from '../../types';

const SAVE_FAILED = "Couldn't save your changes. Check your connection and try again.";
const BIO_MAX = 300;

function ProfileForm({ user }: { user: UserDto }) {
  const { updateUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio ?? '');
  const [errors, setErrors] = useState<{ name?: string; bio?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = name !== user.name || bio !== (user.bio ?? '');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) return setErrors({ name: 'Enter your name.' });
    setErrors({});
    setBusy(true);
    try {
      const updated = await updateProfile({ name: name.trim(), bio: bio.trim() || null });
      updateUser(updated);
      setName(updated.name);
      setBio(updated.bio ?? '');
      toast('Changes saved');
    } catch (err) {
      const fields = getFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      else setFormError(getErrorMessage(err, SAVE_FAILED));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-section" onSubmit={onSubmit} noValidate aria-labelledby="profile-heading">
      <h2 id="profile-heading">Profile</h2>
      <p>Your name and bio appear on your stories and comments.</p>
      {formError && <FormError>{formError}</FormError>}
      <Input
        label="Name"
        name="name"
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        maxLength={80}
        required
      />
      <TextArea
        label="Bio"
        name="bio"
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        error={errors.bio}
        hint={`Optional. ${bio.length}/${BIO_MAX} characters.`}
        maxLength={BIO_MAX}
      />
      <dl className="readonly-list">
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABELS[user.role]}</dd>
        <dt>Member since</dt>
        <dd>{formatDate(user.createdAt)}</dd>
      </dl>
      <div className="form-actions">
        <Button type="submit" variant="primary" busy={busy} disabled={!dirty}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

type PwField = 'currentPassword' | 'newPassword' | 'confirmPassword';

function PasswordForm() {
  const toast = useToast();
  const [values, setValues] = useState<Record<PwField, string>>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<Partial<Record<PwField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (field: PwField) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const next: Partial<Record<PwField, string>> = {
      currentPassword: values.currentPassword ? undefined : 'Enter your current password.',
      newPassword: passwordProblem(values.newPassword) ?? undefined,
      confirmPassword:
        values.confirmPassword === values.newPassword
          ? undefined
          : "The new passwords don't match.",
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    setBusy(true);
    try {
      await changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      setValues({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast('Password changed');
    } catch (err) {
      const fields = getFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      else if (getStatus(err) === 400 || getStatus(err) === 403)
        setErrors({ currentPassword: getErrorMessage(err, 'Your current password is incorrect.') });
      else setFormError(getErrorMessage(err, SAVE_FAILED));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="form-section"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="password-heading"
    >
      <h2 id="password-heading">Change password</h2>
      <p>You'll stay logged in on this device.</p>
      {formError && <FormError>{formError}</FormError>}
      <Input
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={values.currentPassword}
        onChange={set('currentPassword')}
        error={errors.currentPassword}
      />
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        hint={PASSWORD_HINT}
        value={values.newPassword}
        onChange={set('newPassword')}
        error={errors.newPassword}
      />
      <Input
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        value={values.confirmPassword}
        onChange={set('confirmPassword')}
        error={errors.confirmPassword}
      />
      <div className="form-actions">
        <Button type="submit" variant="primary" busy={busy}>
          Change password
        </Button>
      </div>
    </form>
  );
}

export default function ProfileSettingsPage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="page">
      <title>Profile settings · Sonder</title>
      <div className="page-header">
        <h1>Profile settings</h1>
      </div>
      <ProfileForm key={user.id} user={user} />
      <PasswordForm />
    </div>
  );
}
