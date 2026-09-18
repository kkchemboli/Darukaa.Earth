import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

export default function Home() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function onLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <h1>Darukaa.Earth</h1>
        <p>
          Signed in as <strong>{user?.email}</strong>
        </p>
        <button type="button" onClick={onLogout}>
          Log out
        </button>
      </section>
    </main>
  );
}
