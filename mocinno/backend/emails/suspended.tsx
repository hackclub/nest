// Email template taken from React Email official templates, 01-Barebones activation.tsx

import {
	Body,
	Column,
	Container,
	Head,
	Heading,
	Html,
	Img,
	Preview,
	Row,
	Section,
	Tailwind,
	Text
} from 'react-email';
import { barebonesBoxedTailwindConfig } from './theme';

export const subject = '';

const preview = '';
const heading = '';
const body = '';

interface SuspendedEmailProps {
	email: string;
}

const paragraph = 'font-16 text-fg-2 mt-0 mb-4 text-left font-sans';

export const SuspendedEmail = (_: SuspendedEmailProps) => (
	<Tailwind config={barebonesBoxedTailwindConfig}>
		<Html>
			<Head></Head>
			<Body className="bg-bg-2 m-0 text-center font-sans">
				<Preview>{preview}</Preview>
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
										{heading}
									</Heading>
								</Section>

								<Text className={`${paragraph} mb-0`}>{body}</Text>
							</Section>
						</Section>
					</Section>
				</Container>
			</Body>
		</Html>
	</Tailwind>
);

SuspendedEmail.PreviewProps = {
	email: 'orpheus@hackclub.com'
} satisfies SuspendedEmailProps;

export default SuspendedEmail;
