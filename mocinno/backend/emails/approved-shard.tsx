// Email template taken from React Email official templates, 01-Barebones activation.tsx

import {
	Body,
	Button,
	CodeInline,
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

interface ApprovedShardEmailProps {
	username: string;
	shard: string;
	region: string;
	domain: string;
	url: string;
}

export const ApprovedShardEmail = ({
	username,
	shard,
	region,
	url,
	domain
}: ApprovedShardEmailProps) => (
	<Tailwind config={barebonesBoxedTailwindConfig}>
		<Html>
			<Head></Head>
			<Body className="bg-bg-2 m-0 text-center font-sans">
				<Preview>Your nest account {username} was approved</Preview>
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

							<Section className="bg-bg-2 mobile:px-6 mobile:py-12 rounded-[8px] px-10 py-16 text-center">
								<Section className="mb-3">
									<Heading as="h1" className="font-28 text-fg m-0 font-sans">
										Nest account approved!
									</Heading>
								</Section>

								<Text className="font-16 text-fg-2 mx-auto mt-0 mb-4 max-w-95 text-center font-sans">
									Your Nest account has been approved! Your container is hosted in {region}.
								</Text>

								<Text className="font-16 text-fg-2 mx-auto mt-0 mb-4 max-w-95 text-center font-sans">
									You can log in with{' '}
									<CodeInline>
										ssh {username.toLowerCase()}@{domain}
									</CodeInline>{' '}
									(or{' '}
									<CodeInline>
										ssh {username.toLowerCase()}@{shard}.{domain}
									</CodeInline>{' '}
									for lower latency). You can also create domains like{' '}
									<CodeInline>
										{username.toLowerCase()}.{domain}
									</CodeInline>
									,{' '}
									<CodeInline>
										{username.toLowerCase()}.{shard}.{domain}
									</CodeInline>{' '}
									or{' '}
									<CodeInline>
										example.{username.toLowerCase()}.{domain}
									</CodeInline>
									.
								</Text>

								<Text className="font-16 text-fg-2 mx-auto mt-0 mb-8 max-w-95 text-center font-sans">
									By default, you have 2GB of RAM, 2 CPU cores, and 16 GB of storage. You can manage
									your SSH keys and domains below. If you have any questions, please ask in
									#nest-help!
								</Text>

								<Section className="mb-6 text-center">
									<Button
										href={url}
										className="bg-fg font-16 text-fg-inverted inline-block rounded-lg px-7 py-4 text-center font-sans leading-6"
									>
										Manage container
									</Button>
								</Section>
							</Section>
						</Section>
					</Section>
				</Container>
			</Body>
		</Html>
	</Tailwind>
);

ApprovedShardEmail.PreviewProps = {
	username: 'quetzal',
	shard: 'b',
	region: 'Falkenstein, Saxony',
	domain: 'hackclub.app',
	url: 'https://dashboard.hackclub.app'
} satisfies ApprovedShardEmailProps;

export default ApprovedShardEmail;
