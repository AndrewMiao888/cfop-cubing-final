<script setup lang="ts">
const route = useRoute()
const isAcademy = computed(() => route.path === '/cubeacademy' || route.path.startsWith('/cubeacademy/'))
const isLegacy = computed(() => route.path === '/og' || route.path.startsWith('/og/'))

useHead(() => isAcademy.value ? {
  title: 'Cube Academy — Cubing Made Simple',
  meta: [
    { name: 'description', content: 'Step-by-step Rubik’s Cube tutorials, algorithms and practice tools.' },
    { property: 'og:title', content: 'Cube Academy — Cubing Made Simple' },
    { property: 'og:url', content: 'https://cubeflow3d.vercel.app/cubeacademy/' }
  ],
  link: [{ rel: 'canonical', href: 'https://cubeflow3d.vercel.app/cubeacademy/' }]
} : {})
</script>

<template>
  <NuxtRouteAnnouncer />
  <LegacyCubeflow v-if="isLegacy" initial-view="dashboard" />
  <SpeedTimer v-else-if="!isAcademy" />
  <NuxtLayout v-else><NuxtPage /></NuxtLayout>
  <GlobalAlgSearch />
</template>
