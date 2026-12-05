<script lang="ts">
	let { name, size = 24 }: { name: 'home' | 'list' | 'tag' | 'shield' | 'user' | 'wallet'; size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	{#if name === 'home'}
		<path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h5v-6h4v6h5V9.5" />
	{:else if name === 'list'}
		<rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" />
	{:else if name === 'tag'}
		<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.5" />
	{:else if name === 'shield'}
		<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" />
	{:else if name === 'wallet'}
		<path d="M4 7a2 2 0 0 1 2-2h12v4" /><rect x="4" y="7" width="16" height="13" rx="2" /><path d="M16 13.5h.01" />
	{:else if name === 'user'}
		<circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
	{/if}
</svg>
