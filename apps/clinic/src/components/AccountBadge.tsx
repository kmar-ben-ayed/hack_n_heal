import { Icon } from "./Icon";

/** The patient's account state: an interface status, shown with an icon and a word. */
export function AccountBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="badge badge-primary"><Icon name="checkCircle" size={14} /> Compte actif</span>
  ) : (
    <span className="badge badge-warning"><Icon name="clock" size={14} /> Code en attente</span>
  );
}
