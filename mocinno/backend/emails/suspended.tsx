// Email template taken from React Email official templates, 01-Barebones activation.tsx

import {
	Body,
	Column,
	Container,
	Head,
	Heading,
	Html,
	Img,
	Link,
	Preview,
	Row,
	Section,
	Tailwind,
	Text
} from 'react-email';
import { barebonesBoxedTailwindConfig } from './theme';

export const subject = 'Your Nest container has been suspended for not shipping a project';

interface SuspendedEmailProps {
	email: string;
	username: string;
	ctid: number;
}

const paragraph = 'font-16 text-fg-2 mt-0 mb-4 text-left font-sans';

export const SuspendedEmail = ({ email, username, ctid }: SuspendedEmailProps) => (
	<Tailwind config={barebonesBoxedTailwindConfig}>
		<Html>
			<Head></Head>
			<Body className="bg-bg-2 m-0 text-center font-sans">
				<Preview>
					Your container was suspended because you haven't shipped a project to Hack Club.
				</Preview>
				<Container className="mobile:mt-0 mx-auto mt-8 w-full max-w-160">
					<Section>
						<Section className="bg-bg mobile:px-2 px-6 py-4">
							<Section className="mb-3 px-6">
								<Row>
									<Column className="w-1/2 py-1.75 align-middle">
										<Row>
											<Column className="w-8 align-middle">
												<Img
													src="https://hackclub.app/favicon.png"
													alt="Nest Logo"
													width={48}
													className="block"
												/>
											</Column>
										</Row>
									</Column>
									<Column align="right" className="w-1/2 py-1.75 align-middle">
										<Text className="font-13 m-0 text-right font-sans">
											<span className="text-fg-3">Nest</span>
										</Text>
									</Column>
								</Row>
							</Section>

							<Section className="bg-bg-2 mobile:px-6 mobile:py-10 rounded-[8px] px-10 py-12 text-left">
								<Section className="mb-6">
									<Heading as="h1" className="font-28 text-fg m-0 text-left font-sans">
										Your container has been suspended
									</Heading>
								</Section>

								<Text className={paragraph}>
									Hello! Since resources on Nest are limited, we're keeping containers for people
									who've shipped a project to Hack Club, which we mentioned in an email last month.
									You've been on Nest for at least 3 months and haven't shipped one yet, so your
									container has been suspended.
								</Text>

								<Text className={paragraph}>
									Nothing on your container has been deleted. Once you ship a project to any
									program, your container will be restored automatically, usually within a day of
									your ship being approved.
								</Text>

								<Text className={paragraph}>
									If you've already shipped something, or a program's review is taking a while, fill
									out{' '}
									<Link
										href={`https://forms.hackclub.com/shipped-nest?${new URLSearchParams({
											email,
											suspended: 'true',
											username,
											ctid: String(ctid)
										})}`}
									>
										https://forms.hackclub.com/shipped-nest
									</Link>{' '}
									and we'll check with the program.
								</Text>

								<Text className={paragraph}>
									Remember that any project shipped to Hack Club counts! You can find a list of
									active programs at{' '}
									<Link href="https://hackclub.com/programs">hackclub.com/programs</Link>.
								</Text>

								<Text className={paragraph}>
									If you'd rather leave Nest and have your data deleted, you can request it through
									the link in our{' '}
									<Link href="https://hackclub.com/privacy-and-terms">
										privacy policy and terms
									</Link>
									.
								</Text>

								<Text className={`${paragraph} mb-0`}>
									If you have any questions, feel free to DM me{' '}
									<Link href="https://hackclub.enterprise.slack.com/team/U08PUHSMW4V">@sahil</Link>{' '}
									on Slack or email <Link href="mailto:nest@hackclub.com">nest@hackclub.com</Link>.
								</Text>
							</Section>
						</Section>
					</Section>
				</Container>
			</Body>
		</Html>
	</Tailwind>
);

SuspendedEmail.PreviewProps = {
	email: 'orpheus@hackclub.com',
	username: 'orpheus',
	ctid: 100
} satisfies SuspendedEmailProps;

export default SuspendedEmail;
