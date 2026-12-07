import { Link } from 'react-router';
import { fullName, lifespan, type PersonSummary } from './people-format.ts';

export default function PersonLink({
	person
}: {
	person: Pick<PersonSummary, 'id' | 'given' | 'surname' | 'suffix' | 'sex' | 'birth_year' | 'death_year' | 'deceased'>;
}) {
	const span = lifespan(person);
	return (
		<span className="personlink">
			<Link to={`/people/${person.id}`}>{fullName(person)}</Link>{' '}
			{span && <span className="muted">{span}</span>}
		</span>
	);
}
