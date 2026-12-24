import { ResourceIcon } from './ResourceIcon.tsx';

export function ForgeEquipmentAvatar({
  name,
  image,
  size = 34,
}: {
  name: string;
  image: string | null;
  size?: number;
}) {
  if (image) {
    return (
      <span className="forge-equip-avatar" style={{ width: size, height: size }}>
        <img src={image} alt="" width={size} height={size} />
      </span>
    );
  }
  return (
    <ResourceIcon
      resource={{ id: 'forge-equipment', name, category: 'equipment', icon: null }}
      size={size}
    />
  );
}
