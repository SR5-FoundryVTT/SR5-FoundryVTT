import { SystemType } from '../Parser';
import { Weapon } from '../../schema/WeaponsSchema';
import { WeaponParserBase } from './WeaponParserBase';
import { BlastType } from 'src/module/types/item/Weapon';
import { WeaponHelper } from '../../helper/WeaponHelper';

export class ThrownParser extends WeaponParserBase {
    public GetBlast(system: SystemType<'weapon'>, jsonData: Weapon): BlastType {
        const { radius, dropoff } = WeaponHelper.parseBlast(jsonData.damage._TEXT);
        return { radius: WeaponHelper.blastRadius({ radius, dropoff }, system.action.damage.base), dropoff };
    }

    protected override getSystem(jsonData: Weapon) {
        const system = super.getSystem(jsonData);

        const rangeCategory = jsonData.range?._TEXT || jsonData.category._TEXT;
        system.thrown.ranges = this.getRangeData(rangeCategory);

        system.thrown.blast = this.GetBlast(system, jsonData);

        return system;
    }
}
