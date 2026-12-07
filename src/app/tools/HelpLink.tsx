import { Icon } from '../../design-system';
import { helpHref, type HelpTopic } from './helpLinks';
import './tools.css';

/** Lien discret vers la rubrique d'aide de l'écran ouvert. */
export function HelpLink({ topic, children }: { topic: HelpTopic; children: string }) {
  return <a className="app-help-context" href={helpHref(topic)}><Icon name="info" size={18} />{children}</a>;
}
